package org.tormap.util

import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.StringSpec
import io.kotest.matchers.collections.shouldNotBeEmpty
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import java.io.File
import java.time.LocalDate

class RelayEventsParserTest :
    StringSpec({
        fun event(
            id: String = "\"2014-12-lizardnsa\"",
            title: String = "\"Thousands of relays join\"",
            from: String = "\"2014-12-26\"",
            to: String = "\"2014-12-28\"",
            countries: String = "[]",
            links: String = "[\"https://example.com/a\"]",
            extra: String = "",
        ) = """{"id": $id, "title": $title, "from": $from, "to": $to, "countries": $countries, "links": $links$extra}"""

        fun parse(vararg events: String, hidden: String = "[]") = RelayEventsParser.parse(
            """{"events": [${events.joinToString()}], "hiddenTorMetricsEntries": $hidden}""".toByteArray(),
        )

        fun error(vararg events: String, hidden: String = "[]") =
            shouldThrow<InvalidRelayEventsException> { parse(*events, hidden = hidden) }.message!!

        // The same check guards the list the backend loads from the default branch
        "the list in the repository is valid" {
            val list = RelayEventsParser.parse(File("../data/events.json").readBytes())
            list.events.shouldNotBeEmpty()
        }

        "parses a valid event" {
            val list = parse(
                event(countries = "[\"CN\", \"DE\"]"),
                event(id = "\"ongoing\"", to = "null"),
                hidden = "[\"https://metrics.torproject.org/news.atom#2023-11-16Removal12\"]",
            )
            list.events[0] shouldBe RelayEvent(
                "2014-12-lizardnsa",
                "Thousands of relays join",
                LocalDate.of(2014, 12, 26),
                LocalDate.of(2014, 12, 28),
                listOf("CN", "DE"),
                listOf("https://example.com/a"),
            )
            list.events[1].to shouldBe null
            list.hiddenTorMetricsEntries shouldBe setOf("https://metrics.torproject.org/news.atom#2023-11-16Removal12")
        }

        "rejects malformed documents" {
            shouldThrow<InvalidRelayEventsException> { RelayEventsParser.parse("not json".toByteArray()) }
            shouldThrow<InvalidRelayEventsException> { RelayEventsParser.parse("[]".toByteArray()) }
            shouldThrow<InvalidRelayEventsException> { RelayEventsParser.parse("{}".toByteArray()) }
            shouldThrow<InvalidRelayEventsException> {
                RelayEventsParser.parse("""{"events": [], "x": 1}""".toByteArray())
            }
            shouldThrow<InvalidRelayEventsException> { RelayEventsParser.parse("""{"events": []} {}""".toByteArray()) }
            shouldThrow<InvalidRelayEventsException> {
                RelayEventsParser.parse("""{"events": [], "events": []}""".toByteArray())
            }
        }

        "rejects invalid events" {
            error(event(extra = ", \"note\": \"x\"")) shouldContain "unknown field 'note'"
            error(
                """{"id": "a", "title": "b", "from": "2014-12-26", "countries": [], "links": ["https://e.com"]}""",
            ) shouldContain
                "missing 'to'"
            error(event(), event()) shouldContain "Duplicate id"
            error(event(id = "\"Upper\"")) shouldContain ".id"
            error(event(id = "1")) shouldContain ".id must be a string"
            error(event(title = "\"\"")) shouldContain ".title"
            error(event(title = "\"${"x".repeat(121)}\"")) shouldContain ".title"
            error(event(title = "\"a\\u0007b\"")) shouldContain "control characters"
            error(event(from = "\"2014-02-30\"")) shouldContain ".from"
            error(event(from = "\"14-12-26\"")) shouldContain ".from"
            error(event(to = "\"2014-12-01\"")) shouldContain "must not be before"
            error(event(countries = "[\"cn\"]")) shouldContain ".countries[0]"
            error(event(countries = "[\"XX\"]")) shouldContain ".countries[0]"
            error(event(countries = "[\"CN\", \"CN\"]")) shouldContain "duplicates"
            error(event(links = "[]")) shouldContain ".links"
            error(event(links = "[\"http://example.com\"]")) shouldContain ".links[0]"
            error(event(links = "[\"javascript:alert(1)\"]")) shouldContain ".links[0]"
            error(event(links = "[\"https://user:pw@example.com\"]")) shouldContain ".links[0]"
            error(event(links = "[\"https://example.com/a b\"]")) shouldContain ".links[0]"
            error(event(), hidden = "[\"https://example.com/news.atom#1\"]") shouldContain "hiddenTorMetricsEntries[0]"
        }
    })
