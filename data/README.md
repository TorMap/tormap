# Relay events

`events.json` lists events that explain unusual days in the number of relays, such as blocks, attacks or mass
removals. The map shows them on the date slider, Lite and the CLI list them (`/v1/events`). The backend loads this file
from the default branch once a day, so a merged change shows up without a new release.

Each event needs:

| Field       | Rules                                                                                          |
|-------------|------------------------------------------------------------------------------------------------|
| `id`        | Unique, lowercase letters, digits and `-`, at most 80 characters. Don't change it later.        |
| `title`     | One short sentence, at most 120 characters.                                                    |
| `from`      | First day, like `2014-12-26`.                                                                  |
| `to`        | Last day, `null` while the event lasts. Not before `from`.                                     |
| `countries` | Affected countries as ISO 3166 codes like `CN`, or `[]` for the whole network.                 |
| `links`     | 1 to 5 `https://` links to sources that describe the event.                                    |

The backend also shows entries of the [Tor Metrics timeline](https://metrics.torproject.org/news.html) about relays
(CC BY 3.0 US). To hide one that doesn't fit, add its Atom entry ID (like
`https://metrics.torproject.org/news.atom#2023-11-16Removal12`) to `hiddenTorMetricsEntries`.

A list with any error is not used: the backend keeps the last valid list. The backend tests check the file, so run
`./gradlew test --tests 'org.tormap.util.RelayEventsParserTest'` in `backend/` before opening a pull request.

A weekly workflow opens an issue that lists the days with an unusual number of relays that no event explains yet.
