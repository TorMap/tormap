# TorMap Threat Model

Scope: this repository (`backend/`, `frontend/`, `.github/`) and the reference deployment (`backend/docker-compose.yml`,
Docker Hub images, Firebase Hosting). Review this file when changing a trust boundary, adding an endpoint, an outbound
call, a dependency source or a deployment default. Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## System overview

TorMap is a public, read-only data platform. The Spring Boot backend periodically downloads Tor relay descriptors from
Tor Project Collector, parses them with a vendored copy of metrics-lib, enriches them with offline GeoIP/ASN databases,
stores them in PostgreSQL and serves them as JSON. It also imports the estimated number of relay users per country from
the Tor Metrics CSV `userstats-relay-country.csv`. The React frontend (static files on Firebase Hosting or nginx) renders
the data on a map. For browsers without JavaScript, the backend also serves TorMap Lite (`/lite/**`): HTML pages and
map images it renders itself. There are no user accounts. The only privileged role is the actuator admin.

```
Browser ──HTTPS──> Frontend (static)            Tor Collector (HTTPS, index.json + tarballs),
   │                                            Tor Metrics (HTTPS, one CSV, timeline Atom feed),
   │                                            GitHub raw (HTTPS, curated event list)
   │                                                    │
   └──HTTP(S) /relay/**, /v1/** ──> Backend (Spring Boot) <─────┘ scheduled pulls (hourly / 12h / daily)
   Operator ── Basic auth ─> /actuator/**  │  ├──> PostgreSQL
                                           │  ├──> DNS resolver (PTR + forward lookups, per request)
                                           │  └──> New Relic OTLP (optional, outbound only: metrics, WARN/ERROR logs)
```

## Assets

| Asset                                | Why it matters                                                                  |
|--------------------------------------|---------------------------------------------------------------------------------|
| Service availability                 | The main security property: public API, scheduler, DB. Low-effort DoS matters.  |
| Data integrity                       | Correct relay, family and location data. Users draw conclusions about Tor.      |
| Actuator admin plane                 | Log file, thread dumps, recent HTTP exchanges, metrics, request mappings, cache eviction.             |
| Secrets                              | `TORMAP_ADMIN_PASSWORD`, DB password, `NEW_RELIC_INGEST_KEY`, CI secrets (Docker Hub, Firebase, release app private key). |
| Host and volume                      | `/tormap-data` (tens of GB of descriptors), log directory.                       |
| Release artifacts                    | `tormap/backend`, `tormap/frontend` and `tormap/cli` images, CLI binaries on GitHub releases, tormap.org frontend. |

Relay data is public by design, so confidentiality of relay data is not an asset.

## Trust boundaries and entry points

| # | Boundary                         | Input (attacker control)                                                                 | Main threats                                                   | Code |
|---|----------------------------------|------------------------------------------------------------------------------------------|----------------------------------------------------------------|------|
| 1 | Public API `/relay/**`, `/v1/**`, `/` | Path params `id`, `day`, `month`, `fingerprint`; query params `month`, `from`, `to` and the relay search parameters (v1); JSON arrays of IDs (≤ 50 000 / 5 000); headers (direct) | Memory/CPU/DB exhaustion, cache thrash, error leakage          | `adapter/controller/`, `config/AppConfig.kt`, `config/CacheConfig.kt` |
| 2 | HTTP Basic authentication        | `Authorization` header on `/actuator/**` (direct)                                         | Brute force, password-hashing CPU cost, cleartext creds without TLS | `config/SecurityConfig.kt` |
| 3 | Admin plane `/actuator/**`       | Requests from whoever holds the admin password                                            | Info disclosure (log file, thread dumps, exchanges), cache eviction | `application.yml` `management.*` |
| 4 | Reverse proxy headers            | `X-Forwarded-*` (direct if the backend port is exposed)                                   | Spoofed client IP/scheme/host in logs, redirects, exchanges    | `server.forward-headers-strategy`, `server.tomcat.remoteip.*` in `application.yml` |
| 5 | Relay-published descriptor data  | Nickname, contact, platform, family entries, address, traffic histories of extra-info descriptors (indirect: any relay operator) | Parser edge cases, expensive family computation, stored XSS, made-up traffic numbers | `service/Descriptor*`, `service/RelayTrafficImportService.kt`, `util/RelayFamilies.kt`, `util/DailyTraffic.kt`, vendored `org.torproject.descriptor` |
| 6 | Collector download                | `index.json` (`path`, file names, sizes, mtimes), tar/xz/bz2 archives (trusted, HTTPS)    | SSRF via index URLs, path traversal, decompression or disk bombs, hung downloads | `descriptor/index/*`, `impl/DescriptorReaderImpl.java`, `service/RelayTrafficImportService.kt` |
| 7 | DNS                               | PTR records and forward lookups for relay IPs (indirect: whoever controls the IP's reverse zone) | Slow lookups that tie up request threads, spoofed host names   | `service/ReverseDnsLookupService.kt` |
| 8 | Frontend rendering                | API JSON (backend-controlled, relay-derived strings)                                     | XSS through HTML sinks (map tooltips/popups, raw HTML APIs)     | `frontend/src/util/layer-construction.ts`, `components/dialogs/relay/` |
| 9 | Deployment configuration          | Env vars, Spring profile, compose port mappings (operator)                               | Exposed DB, Swagger on, no TLS, default credentials            | `docker-compose*.yml`, `application*.yml`, `build.gradle.kts` (Jib) |
| 10| CI/CD and supply chain            | Dependencies, actions, Renovate PRs, AI agent instructions (developer / upstream)         | Malicious package, secret theft, prompt injection via changelogs | `.github/`, `renovate.json`, `frontend/.yarnrc.yml`, `AGENTS.md` |
| 11| Tor Metrics CSV download         | `userstats-relay-country.csv` (HTTPS, trusted host, content untrusted): dates, country codes, numbers | Oversized or endless response, malformed or poisoned rows, redirect to another host | `service/CountryUsageService.kt`, `util/UserStatsCsvParser.kt`, `config/value/UsageStatisticsConfig.kt` |
| 12| TorMap Lite `/lite/**`           | Query parameters (day, position, zoom, filters, layers, clicked map or timeline pixel, search text), relay/family/AS IDs, direct; relay-derived strings in HTML (indirect) | CPU exhaustion by rendering many distinct map images, XSS in server-rendered HTML, open redirects | `adapter/controller/LiteController.kt`, `lite/` |
| 13| Relay events download        | `data/events.json` from the default branch (GitHub raw, changed by reviewed pull requests) and the Tor Metrics timeline Atom feed (HTTPS, trusted host, content untrusted): titles, dates, countries, links | XXE or entity expansion, oversized response, `javascript:` or other unsafe links shown to visitors, a broken list hiding all events | `service/RelayEventService.kt`, `util/RelayEventsParser.kt`, `util/TorMetricsNewsParser.kt`, `config/value/RelayEventsConfig.kt` |

## Assumptions

- The backend runs as a single instance behind a TLS-terminating reverse proxy or CDN. The app itself serves plain HTTP
  on 8080 and does not enforce HTTPS or rate limits; both are expected from the edge. The edge should also limit request
  body sizes; the app enforces its own limit regardless.
- The defaults in `application.yml` are the production settings: Swagger and API docs off, CSP header on, production
  CORS origins, public cache headers, no database password fallback. Production needs no Spring profile. Only the
  `dev` profile (`./gradlew bootRun`, `docker-compose.override.yml`) enables Swagger, allows `http://localhost:3000`
  and falls back to the database password `postgres`. springdoc and Swagger UI are `developmentOnly` dependencies:
  they are not in the boot jar or the Jib image, so only `./gradlew bootRun` can serve Swagger.
- The reference `docker-compose.yml` publishes no database port and binds the backend to `127.0.0.1:8080` only, because
  Docker's port publishing bypasses host firewalls such as ufw.
- Tor Collector and its TLS are trusted in normal operation. Collector compromise is in scope only for "bounded damage"
  (no code execution, no writes outside `/tormap-data`, no unbounded resource use).
- Relay operators are untrusted. Running a relay is cheap and its descriptors end up in the DB and permanently in the
  public API. Signatures on descriptors are not verified by TorMap.
- The DB is reachable only by the backend. Anyone with DB write access fully controls API output.
- New Relic (only with `NEW_RELIC_INGEST_KEY`) receives metrics and the WARN and ERROR log lines with their stack
  traces, which can contain request paths and relay data but no secrets (secrets are never logged). New Relic and
  anyone with access to the account are trusted with them like with the log file. Spring MVC's WARN line for each
  rejected request (`DefaultHandlerExceptionResolver`) is not exported, so unauthenticated requests can't flood the
  ingest quota with their own values.
- Admin password holders are trusted. The actuator does not expose `env`, `heapdump`, `shutdown` or `configprops`.

## Existing controls

- `SecurityConfig`: three filter chains. The actuator chain requires role `ADMIN` via HTTP Basic. The Lite chain allows
  only GET on `/lite` and `/lite/**`. The public chain has no
  authentication: only `/`, `/error`, `/relay/**`, GET on `/v1/**` and static files are allowed, everything else is denied, and
  `Authorization` headers are ignored. With no admin password configured, no user exists and the actuator is
  unreachable. Swagger is public only when enabled. Stateless sessions, no form login. CSRF (double-submit cookie) for
  unsafe actuator methods. `SecurityRulesTest` pins these rules.
- Admin password is read only from the environment (`TORMAP_ADMIN_PASSWORD`) and only kept BCrypt-hashed in memory.
  Never stored in config files.
- Forwarded headers: Tomcat's `RemoteIpValve` (`server.forward-headers-strategy: native`) applies `X-Forwarded-For`,
  `-Proto` and `-Host` only for connections from `server.tomcat.remoteip.internal-proxies` (loopback and private
  networks). There is no application filter that trusts these headers from any client.
- Security headers: `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, CSP `default-src 'none'` when
  Swagger is off. Lite pages always get a CSP that allows only same-origin images, stylesheets and form targets and no
  scripts at all. `/.well-known/security.txt` (RFC 9116, GET only) points to the GitHub advisory form.
- Frontend hosts (`frontend/firebase.json`, `frontend/nginx.conf` with `frontend/security-headers.conf`) send the same
  headers with a CSP that allows scripts only from the own origin, images from the own origin, `data:`, the CARTO tile
  host and GitHub avatars, and requests only to the own origin and `api.tormap.org`. Styles need `'unsafe-inline'`,
  because MUI (Emotion) inserts `<style>` elements at runtime and static hosting cannot add per-request nonces. Keep
  both files in sync when the app needs a new host or a different backend URL.
- TorMap Lite: HTML is written only through `lite/Html.kt`, which escapes every text and attribute value and accepts
  only literal element and attribute names. Relay-derived values never become a link target unless they match a strict
  format first (fingerprint: 40 hex characters, IP address: hex digits, `:` and `.`). Relay search scans only the
  cached relays of one day (queries up to 100 characters, at most one indexed details lookup for a fingerprint) and
  lists at most 500 relays. Query parameters are parsed leniently (invalid values become defaults),
  redirects only go to `/lite/` with a query built from parsed values. Map images have two fixed sizes, zoom levels 2
  to 10 and a center snapped to a 32 pixel grid. Groupings, the weight setting and the top relay count only take values
  from fixed lists, and a selected family, autonomous system or country is dropped unless the day has relays of it, so
  the number of distinct images stays bounded by the data. The heatmap and country usage settings are booleans. The
  timeline image (`/lite/timeline.png`) depends only on a day that has data and the map size. Images are cached (100 images, 1 hour), only days that have data are
  looked up, and at most half the CPU cores render at once (other requests wait up to 5 s, then get `503`).
- Input validation: `@Size` limits on POST ID lists, typed `Long` path variables, strict day and month parsing
  (`CanonicalDates`: canonical form only, four digit years from 1000 on, so no value reaches PostgreSQL outside its date
  range and a request can not cause a server error with a stack trace in the log). Request
  bodies are limited to `app.http.request.max-body-bytes` (1 MiB, `RequestBodyLimitConfig`: `413` on a larger
  `Content-Length`, chunked bodies cut off at the same size). Jackson limits the document length to the same size and
  the token count to 60 000 (`spring.jackson.factory.constraints.read.*`), so oversized ID lists fail before they are
  fully deserialized.
- Persistence uses Spring Data derived queries and bound parameters only, no string-built SQL/JPQL. The relay search
  (`RelaySearchRepository`) joins constant conditions and binds every value. Flyway migrations with `ddl-auto: validate`.
- API v1 (`/v1/**`, `ApiV1Controller`): the stable public API for the CLI and other clients, GET only. Its contract
  is the committed `api/openapi-v1.json`, kept in sync by `ApiV1OpenApiSpecTest`. Filters (country, flag, AS,
  nickname) run in the client over a whole cached day, so query parameters can not multiply server-side cache keys.
  The only query parameters (`month` on the fingerprint lookup, `from`/`to` on daily counts) are strictly parsed and
  are not cache keys. The fingerprint must be 40 hex characters. The relays of a day have their own cache of 40 days, which the map uses too: it is warmed up after each import, and empty days are not cached.
- Relay search (`/v1/search/relays`): the one v1 endpoint with free query parameters, so it is not cached. Instead each
  parameter is strictly parsed (`RelaySearchQuery`), every criterion is answered by an index, wildcard nicknames need 3
  letters in a row, pages stop at 1000 results, at most 4 searches run at once (429 otherwise) and a query is cancelled
  after 10 seconds (503).
- CLI (`cli/`): a read-only client of API v1, run by users. It treats API responses as untrusted. Terminal output is
  an allowlist, enforced at the sink: stdout, stderr (including stack traces) and `--output` files are wrapped in
  `TerminalSafePrintStream`, which lets only visible text (letters, marks, numbers, punctuation, symbols, spaces), line
  feeds, tabs and CRLF through and replaces everything else, so control and escape sequences, bidirectional and other
  format characters can not reach the terminal on any code path. Formatting sanitizes values by the same rule:
  tables and CSV replace line breaks and tabs inside values too, so a value can not fake a row; JSON and NDJSON escape
  the characters as `\u` and keep the values exact. `TerminalSafetyTest` runs every command and format against an API
  that returns such characters in all strings. Days and
  fingerprints from the API are validated before they become paths or dates, CSV cells starting with `=`, `+`, `-` or `@`
  are prefixed with `'` against spreadsheet formula injection, redirects are not followed, responses are capped at
  64 MB, and path values are validated or URL-encoded. With `--proxy socks5h://…` the proxy resolves the API host, so
  no DNS request leaves outside Tor: the JDK's `HttpURLConnection` would resolve the host itself and send only the IP
  to the proxy, so the CLI's name resolver (`cli/.../LocalDns.kt`) refuses all lookups while a request goes through a
  SOCKS proxy (only the proxy's own host name is resolved locally). The cache holds only public API responses.
  Native binaries are built by `.github/workflows/cli-native.yml` with GraalVM Community from the tagged commit and
  attached to the draft release with a `SHA256SUMS` file and a signed build provenance attestation
  (`gh attestation verify`); only that workflow's `release` job has `contents: write`, `id-token: write` and
  `attestations: write`.
  Published releases are immutable. The binaries carry the JDK's CA certificates from build time. The `tormap/cli`
  image copies the Linux binaries onto a distroless base pinned by digest and runs as a non-root user.
- Caches with bounded entry counts (Caffeine `maximumSize`, unknown cache names rejected). Cache keys built from path variables (day, month) must be canonical: the controllers reject padded forms such as `+0002024-05-01`, and empty results are not cached, so made-up values can not fill or evict a cache. Shallow ETags only on small endpoints; the API v1 day of relays hashes its JSON once per cache fill and answers `If-None-Match` with 304. `CoalesceService`
  bounds concurrent background recomputation per key. The timeline caches can not hold every month and period, so
  uncached timeline loads (`/v1/timeline/**`) run at most 3 at once (`TimelineLoadLimiter`); a load that waits longer
  than 10 s gets a 503 instead of a database connection. Timeline loads, relay searches and Lite image rendering share
  `ConcurrencyGate`: at most 20 requests wait at each and further ones are rejected at once, so waiting requests can
  not take all of Tomcat's 200 threads.
- Ingestion: remote file names must not contain `/`, `\`, `.` or `..`, and target directories must resolve inside the
  download directory (real-path check). Downloads are written to a temp file and kept only if the size matches the
  index. Free-text descriptor fields (contact, platform, protocols) are truncated to 255 characters; family
  entries are stored untruncated. Traffic histories count only for intervals that end between 14 days before and 1 hour
  after the descriptor was published, with at most 1 Tbit/s, so a relay can not add traffic to days far from its
  descriptors or overflow a daily sum.
- Tor Metrics import: one fixed configured URL (http(s) only, no redirects), connect and request timeouts, a
  30 minute deadline for reading and storing the body (`DeadlineInputStream`), at most 128 MB read per response, every line validated (strict date, `[a-z]{2}` country, bounded numbers, no future dates),
  bound parameters only. The API serves the stored rows for a validated `LocalDate`, cached per day with a bounded cache.
- Relay events: two fixed configured URLs (http(s) only, no redirects), connect and request timeouts, a deadline for
  reading the body (`DeadlineInputStream` closes a stalled download), at most 1 MB
  read for the curated list and 16 MB for the feed. The curated list is rejected as a whole on any unknown field or
  invalid value (strict dates, ISO 3166 codes, titles without control characters, https links without credentials),
  the same check the backend tests run on the file in the repository. The Atom parser refuses DTDs and external
  entities, skips invalid entries and keeps only https links. A failed or invalid download keeps the last good copy;
  the image contains the curated list as fallback. The frontend renders titles and links as text and `href`s only.
- Reverse DNS: at most 10 PTR names verified per IP, forward results filtered to public addresses, results cached for
  6 hours with `sync = true`. PTR and forward (A/AAAA) lookups use dnsjava with a 1 s query timeout and run on at most
  8 dedicated threads with a 2 s deadline per IP. Names not verified by then are returned as unverified. When all
  threads are busy, the request gets no host names and the result is not cached.
- Backend container runs as non-root `1000:1000` from a digest-pinned base image. The frontend image (static files only)
  is based on the digest-pinned official `nginx` Alpine image with Alpine updates applied at build time, runs as
  non-root `101` (`frontend/nginx-main.conf`) and listens on port 8080.
- The frontend's service worker (`frontend/src/service-worker/`, served as `/sw.js`) is hand-written without third-party
  code. It answers same-origin GET requests for files of its own build, each checked against the SHA-256 that the
  build recorded, and keeps public relay data for offline use: only 200 JSON answers to GET requests on fixed backend
  paths without query strings, at most 20 days for 60 days and 100 relay details for 7 days. Users can turn this off,
  which deletes the data. Both hosts serve `sw.js` with `no-cache`, so a fixed version replaces a faulty one on the
  next visit.
- Supply chain: Maven Central and npm registry only, Yarn install scripts disabled, 3-day npm age gate, Gradle dependency locking (transitive versions pinned in `gradle.lockfile`), Renovate with
  release age, actions pinned by SHA, Gradle wrapper validation, least-privilege workflow `permissions`, no
  `pull_request_target`, CodeQL, Semgrep and zizmor on PRs and weekly, no restored build caches in jobs that publish, Snyk dependency PR checks, GitHub secret scanning with push protection. The vendored
  metrics-lib is copied from an upstream release tarball. Its checksum and local patches are listed in
  `backend/src/main/java/org/torproject/VENDORED.md`. The IP lookup databases are downloaded at build time from the
  immutable release pinned by `ipLookupDataVersion` in `backend/gradle.properties` (TorMap/ip-lookup-data, a mirror of
  DB-IP Lite) and checked against that release's `SHA256SUMS`. The World Bank population and internet user CSV comes the
  same way from the release pinned by `worldBankDataVersion`; the backend parses it leniently and skips invalid rows.
- Releases: only the Release workflow pushes `v*` tags and version bumps. It uses an installation token of the
  release GitHub App (contents only, this repository only, valid for an hour), created from the app's private key in
  the `release` environment (master only). The tag and master rulesets let only that app bypass them. The Docker Hub secrets live in the
  `docker-hub` environment (master and `v*` tags only), so a workflow on another branch can't read them. The tag
  workflows refuse a tag that doesn't match all three project versions. Published releases are immutable, and the
  frontend and CLI images carry build provenance and an SBOM. The backend image is built without access to any secret and the publish job copies exactly that digest to Docker Hub, with signed build provenance on release tags.

## Threat scenarios

1. **API flooder (unauthenticated, low effort).** Oversized request bodies, cache-busting parameters, authentication
   attempts and requests that trigger expensive back-end work (DB queries, DNS lookups). Goal: exhaust heap, Tomcat
   threads, CPU or DB.
2. **Malicious relay operator.** Publishes descriptors with large or many family entries, odd nicknames, or a PTR zone
   with slow or many answers, to slow down family computation, tie up request threads, or inject content that the
   frontend renders.
3. **Compromised or spoofed Collector (or Tor Metrics).** Serves a manipulated index (URLs, file names, sizes), oversized or endless
   files, or decompression bombs. Goal: SSRF, local file read into the pipeline, disk/heap exhaustion, poisoned
   data.
4. **Admin credential attacker.** Brute-forces HTTP Basic, sniffs it on a deployment without TLS, or finds it in
   shell history or compose files. Goal: log file, thread dumps, HTTP exchanges, cache eviction.
5. **Misconfiguration opportunist.** Scans for deployments with a reachable PostgreSQL port, the backend on plain
   HTTP, or the `dev` profile active in production (CORS for localhost, database password fallback).
6. **Supply-chain attacker.** Publishes a malicious version of a dependency or action, or plants instructions in a
   changelog that an AI reviewer acting on Renovate PRs follows.

## Out of scope or low priority

- Horizontal privilege escalation: there are no user accounts or tenants.
- Disclosure of relay data: it is public. (Disclosure of secrets, logs or internal hosts is in scope.)
- SQL injection: only bound parameters today. Becomes relevant if string-built queries are introduced.
- Volumetric network DDoS: handled at the edge, not by the application.
- Bugs in Tor itself or in Collector: report to the Tor Project.

## Severity calibration

| Severity     | Meaning in this project                                                                                                         |
|--------------|---------------------------------------------------------------------------------------------------------------------------------|
| **Critical** | Remote code execution, admin plane or DB takeover, or file writes outside `/tormap-data` without special preconditions.          |
| **High**     | Unauthenticated single-client outage of the API or scheduler, persistent data poisoning, or stored XSS on tormap.org.            |
| **Medium**   | DoS that needs sustained traffic, a relay, or a non-default but plausible deployment; secret exposure that needs another flaw.    |
| **Low**      | Defense in depth, hardening gaps, issues that need Collector compromise or admin access, or have only cosmetic impact.          |

## Assurance case

Why the controls above are enough for the threats in this model:

- **Threats and boundaries are known:** every entry point is listed in [Trust boundaries](#trust-boundaries-and-entry-points)
  with the code that handles it, and each [threat scenario](#threat-scenarios) maps to controls in
  [Existing controls](#existing-controls).
- **Secure design principles:** least privilege (no accounts, a single admin role that is off without a password,
  non-root containers, least-privilege workflow permissions), fail-safe defaults (deny-by-default filter chains,
  actuator unreachable by default, secure settings outside the `dev` profile), complete mediation (all requests pass
  `SecurityConfig`, pinned by `SecurityRulesTest`), economy of mechanism (read-only public API, few dependencies,
  hand-written service worker), and bounded resources on every untrusted input (sizes, caches, timeouts, threads).
- **Common weaknesses are countered:** injection by bound parameters only; XSS by text-only rendering, escaping in
  `Html` and strict CSPs; SSRF and path traversal by fixed hosts and validated index paths; DoS by input, response and
  cache limits; supply-chain attacks by the rules in [PIPELINE.md](PIPELINE.md). The backend and TorMap Lite follow
  the OWASP ASVS.
- **Verified continuously:** tests for the security rules and parsers, CodeQL, Semgrep and zizmor on every pull
  request, daily fuzzing of the descriptor parsers, dependency and image scanning, and this checklist in reviews.

## Review checklist for changes

- New endpoint: add it to `SecurityConfig` explicitly, extend `SecurityRulesTest`, bound input sizes (the raw request body
  is limited globally, keep new JSON bodies within `app.http.request.max-body-bytes` and the Jackson token limit), and keep heavy work behind a cache with a bounded key space.
- New outbound call: set connect and read timeouts, cap response size, restrict schemes and hosts.
- New relay-derived field: truncate before storing, render as text only in the frontend (no Leaflet string tooltips or
  popups, no `dangerouslySetInnerHTML`) and only through `Html` in the Lite pages.
- Lite change: keep pages GET only, scripts blocked by the Lite CSP, and new image parameters within a small, fixed set
  of values, so new options multiply the number of distinct images as little as possible.
- New external host in the frontend (tiles, images, API): add it to the CSP in `frontend/firebase.json` and
  `frontend/security-headers.conf`, as narrowly as possible.
- Service worker change: cache only GET responses with a bounded key space, entry count and age, never error responses,
  and keep `sw.js` on `no-cache` in `frontend/firebase.json` and `frontend/nginx.conf`.
- Deployment default change: keep the DB unexposed, the backend on localhost behind TLS, secure defaults in
  `application.yml` (development settings only in the `dev` profile) and the actuator off without a password.
