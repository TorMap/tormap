// Lists the days on which the relay count timeline flags an unusual number of relays but no known event explains it,
// in one GitHub issue that is updated every week (.github/workflows/event-review.yml). Entries of the Tor Metrics
// timeline near those days are suggested, so adding an event to data/events.json is a small pull request.
//
// Usage: node .github/scripts/event-review.ts [--dry-run]
// Without --dry-run it needs GH_TOKEN and GH_REPO (owner/name) and opens, updates or closes the issue.
// The outlier detection is the frontend's (frontend/src/util/outliers.ts), so the issue flags the days the map marks.
import {readFileSync} from "node:fs"

import {findOutliers} from "../../frontend/src/util/outliers.ts"

const apiUrl = process.env.TORMAP_API_URL ?? "https://api.tormap.org"
const feedUrl = "https://metrics.torproject.org/news.atom"
const issueTitle = "Unexplained days in the relay count"
const label = "event-review"
const dryRun = process.argv.includes("--dry-run")
/** An event explains outliers up to this many days before and after it, relays take a while to (dis)appear */
const explainMargin = 2
/** Tor Metrics entries up to this many days away are suggested */
const suggestMargin = 7
const maxBytes = 32 * 1024 * 1024

interface DailyCount {
    day: string
    total: number
}

interface Span {
    from: string
    to: string | null
}

interface FeedEntry extends Span {
    id: string
    title: string
    protocols: string[]
}

async function download(url: string, accept: string): Promise<string> {
    const response = await fetch(url, {headers: {Accept: accept}, redirect: "error", signal: AbortSignal.timeout(60_000)})
    if (!response.ok || !response.body) throw new Error(`${url} answered ${response.status}`)
    // Read in chunks, so an endless or huge response is cut off at the limit instead of being held in memory
    const chunks: Uint8Array[] = []
    let size = 0
    for await (const chunk of response.body) {
        size += chunk.byteLength
        if (size > maxBytes) {
            await response.body.cancel().catch(() => undefined)
            throw new Error(`${url} is larger than ${maxBytes} bytes`)
        }
        chunks.push(chunk)
    }
    return Buffer.concat(chunks).toString("utf8")
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** Only well-formed days and spans of the API, which is a trusted source but must not break or inject into the issue */
const isDay = (value: unknown): value is string => typeof value === "string" && DAY.test(value)
const isSpan = (value: unknown): value is Span => {
    const span = value as Partial<Span> | null
    return typeof span === "object" && span !== null && isDay(span.from) && (span.to === null || isDay(span.to))
}

async function json<T>(url: string): Promise<T> {
    return JSON.parse(await download(url, "application/json")) as T
}

function addDays(day: string, days: number): string {
    const date = new Date(`${day}T00:00:00Z`)
    date.setUTCDate(date.getUTCDate() + days)
    return date.toISOString().slice(0, 10)
}

function covers(span: Span, day: string, margin: number): boolean {
    // An ongoing event (to is null) has no end; a made-up end like 9999-12-31 plus the margin would leave year 9999
    return addDays(span.from, -margin) <= day && (span.to === null || day <= addDays(span.to, margin))
}

/** Whether the span starts or ends near the day; long events that started long before are unlikely the cause */
function startsOrEndsNear(span: Span, day: string, margin: number): boolean {
    const near = (edge: string) => addDays(edge, -margin) <= day && day <= addDays(edge, margin)
    return near(span.from) || (span.to !== null && near(span.to))
}

const decodeXml = (text: string) => text
    .replace(/<[^>]*>/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'")
    .replace(/&#(\d{1,6});/g, (entity, code: string) => Number(code) <= 0x10ffff ? String.fromCodePoint(Number(code)) : entity)
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim()

/**
 * The entries of the Tor Metrics timeline. The feed is untrusted, a regular expression is enough for its fixed layout
 * and resolves nothing. Entries that don't match are skipped.
 */
function parseFeed(xml: string): FeedEntry[] {
    const entries: FeedEntry[] = []
    for (const [, entry] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
        const id = /<id>([^<]{1,200})<\/id>/.exec(entry)?.[1]?.trim()
        const title = decodeXml(/<title>([\s\S]{1,1000}?)<\/title>/.exec(entry)?.[1] ?? "")
        const dates = /<dt>Dates<\/dt>\s*<dd>([\s\S]*?)<\/dd>/.exec(entry)?.[1]
        const range = dates && /^(\d{4}-\d{2}-\d{2})(?: to (\d{4}-\d{2}-\d{2}|present))?$/.exec(decodeXml(dates))
        if (!id?.startsWith("https://metrics.torproject.org/news.atom#") || !title || !range) continue
        const protocols = decodeXml(/<dt>Protocols<\/dt>\s*<dd>([\s\S]*?)<\/dd>/.exec(entry)?.[1] ?? "").split(" ")
        const to = range[2] === "present" ? null : (range[2] ?? range[1])
        entries.push({id, title, from: range[1], to, protocols: protocols.filter(Boolean)})
    }
    return entries
}

/** Untrusted text as plain text in Markdown: no mentions, links, HTML, entities or formatting */
function plain(text: string): string {
    return text
        .slice(0, 300)
        // First, so the entities of the next steps stay; an entity like &#64; would become a mention
        .replace(/&/g, "&amp;")
        .replace(/[\\`*_{}[\]()#+\-!|<>~]/g, "\\$&")
        .replace(/@/g, "@​")
        .replace(/:\/\//g, ":​//")
        // GitHub links www.example.org without a scheme
        .replace(/www\./gi, match => `${match.slice(0, 3)}​.`)
}

async function main() {
    const [days, counts, deployedEvents, feed] = await Promise.all([
        json<string[]>(`${apiUrl}/v1/days`),
        json<DailyCount[]>(`${apiUrl}/v1/statistics/daily-counts`),
        // An older backend has no events yet: the curated list of this checkout still counts
        json<unknown>(`${apiUrl}/v1/events`).catch(() => []),
        download(feedUrl, "application/atom+xml").then(parseFeed),
    ])
    // The list of this commit, so an event counts as soon as it is merged, before the backend loads it
    const curated = (JSON.parse(readFileSync(new URL("../../data/events.json", import.meta.url), "utf8")) as {events: Span[]}).events
    const known: Span[] = [...curated, ...(Array.isArray(deployedEvents) ? deployedEvents : [])].filter(isSpan)

    if (!Array.isArray(days) || !Array.isArray(counts)) throw new Error("Unexpected days or daily counts from the API")
    const sortedDays = days.filter(isDay).sort()
    const totals = new Map(counts
        .filter(count => isDay(count?.day) && Number.isFinite(count.total))
        .map(count => [count.day, count.total]))
    const values = sortedDays.map(day => totals.get(day))
    const outliers = findOutliers(values).map(({index, expected}) => {
        const day = sortedDays[index]
        const value = values[index]!
        return {day, value, change: Math.round((value / expected - 1) * 100)}
    })
    const unexplained = outliers.filter(({day}) => !known.some(event => covers(event, day, explainMargin)))

    const lines = [
        `The relay count timeline flags ${outliers.length} days with an unusual number of relays. ` +
        `${unexplained.length} of them are not explained by a known event (within ${explainMargin} days).`,
        "",
        `To explain a day, add an event with a source link to [data/events.json](https://github.com/${process.env.GH_REPO ?? "TorMap/tormap"}/blob/master/data/events.json) ` +
        "(see data/README.md). If a suggested Tor Metrics entry fits but is not about relays, adding it to the list " +
        "with its own source works too. This issue is updated every week and closed when every day is explained.",
        "",
    ]
    for (const {day, value, change} of [...unexplained].reverse()) {
        lines.push(`- [ ] **${day}**: ${value} relays (${change > 0 ? "+" : ""}${change}% compared to the surrounding days)`)
        const suggestions = feed.filter(entry => startsOrEndsNear(entry, day, suggestMargin)).slice(0, 5)
        for (const entry of suggestions) {
            const dates = entry.to === entry.from ? entry.from : `${entry.from} to ${entry.to ?? "present"}`
            const anchor = entry.id.slice(entry.id.indexOf("#") + 1).replace(/[^A-Za-z0-9-]/g, "")
            lines.push(`  - Tor Metrics, ${dates}: ${plain(entry.title)} (${entry.protocols.map(plain).join(", ") || "no protocol"}) ` +
                `\`${anchor}\``)
        }
    }
    lines.push("", "Tor Metrics timeline: https://metrics.torproject.org/news.html (CC BY 3.0 US). Run: " +
        (process.env.RUN_URL ?? "local"))
    const body = lines.join("\n")

    if (dryRun) {
        console.log(body)
        return
    }
    await updateIssue(body, unexplained.length === 0)
}

async function github(path: string, method = "GET", payload?: unknown): Promise<unknown> {
    const response = await fetch(`https://api.github.com/repos/${process.env.GH_REPO}${path}`, {
        method,
        headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${process.env.GH_TOKEN}`,
            "X-GitHub-Api-Version": "2022-11-28",
        },
        body: payload === undefined ? undefined : JSON.stringify(payload),
    })
    if (!response.ok) throw new Error(`GitHub ${method} ${path} answered ${response.status}`)
    return response.json()
}

async function updateIssue(body: string, allExplained: boolean) {
    const issues = await github(`/issues?state=open&labels=${label}&per_page=100`) as {number: number, title: string}[]
    const issue = issues.find(it => it.title === issueTitle)
    if (issue) {
        await github(`/issues/${issue.number}`, "PATCH", allExplained ? {body, state: "closed"} : {body})
        console.log(`Updated issue #${issue.number}${allExplained ? " and closed it" : ""}`)
    } else if (!allExplained) {
        // Creating an issue with a label that does not exist yet creates the label
        const created = await github("/issues", "POST", {title: issueTitle, body, labels: [label]}) as {number: number}
        console.log(`Opened issue #${created.number}`)
    } else {
        console.log("Every flagged day is explained")
    }
}

await main()
