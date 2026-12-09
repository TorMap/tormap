package org.tormap.util

import io.kotest.assertions.throwables.shouldThrowAny
import io.kotest.core.spec.style.StringSpec
import io.kotest.matchers.shouldBe
import java.time.LocalDate

class TorMetricsNewsParserTest :
    StringSpec({
        fun feed() = TorMetricsNewsParserTest::class.java.getResourceAsStream("/events/news.atom")!!

        "parses dates, protocols, places and https links and skips invalid entries" {
            var invalid = 0
            val entries = TorMetricsNewsParser.parse(feed()) { invalid++ }

            invalid shouldBe 2
            entries.map { it.id.substringAfter('#') } shouldBe
                listOf("2023-11-16Removal12", "2017-08-27Short-lived3", "2021-12-22Increase1", "2026-03-09Update41")

            val ator = entries[0]
            ator.title shouldBe "Removal of about 1,000 \"ATOR\" relays."
            ator.from shouldBe LocalDate.of(2023, 11, 16)
            ator.to shouldBe LocalDate.of(2023, 11, 16)
            ator.protocols shouldBe setOf("relay")
            ator.countries shouldBe emptyList()
            ator.links shouldBe listOf("https://blog.torproject.org/tor-network-ator-relays/")

            val spike = entries[1]
            spike.to shouldBe LocalDate.of(2017, 8, 29)
            spike.countries shouldBe listOf("EG", "TR", "KR")
            spike.protocols shouldBe setOf("OR", "relay")

            val ongoing = entries[2]
            ongoing.to shouldBe null
            ongoing.countries shouldBe listOf("FI")
        }

        "refuses documents with a DTD, so entities can not read files or expand" {
            val xml = """
                <?xml version="1.0"?>
                <!DOCTYPE feed [<!ENTITY secret SYSTEM "file:///etc/passwd">]>
                <feed xmlns="http://www.w3.org/2005/Atom"><entry><title>&secret;</title></entry></feed>
            """.trimIndent()
            shouldThrowAny { TorMetricsNewsParser.parse(xml.byteInputStream()) }
        }

        "refuses documents that are not an Atom feed" {
            shouldThrowAny { TorMetricsNewsParser.parse("<html></html>".byteInputStream()) }
            shouldThrowAny { TorMetricsNewsParser.parse("not xml".byteInputStream()) }
        }
    })
