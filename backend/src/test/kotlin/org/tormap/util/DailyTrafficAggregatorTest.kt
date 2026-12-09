package org.tormap.util

import io.kotest.core.spec.style.StringSpec
import io.kotest.matchers.collections.shouldBeEmpty
import io.kotest.matchers.shouldBe
import org.torproject.descriptor.DescriptorSourceFactory
import org.torproject.descriptor.RelayExtraInfoDescriptor
import java.io.File
import java.time.LocalDate

class DailyTrafficAggregatorTest :
    StringSpec({
        val a = "A".repeat(40)
        val b = "B".repeat(40)

        fun aggregate(text: String): List<DailyRelayTraffic> {
            val aggregator = DailyTrafficAggregator()
            DescriptorSourceFactory.createDescriptorParser()
                .parseDescriptors(text.toByteArray(), File("extra-infos"), "extra-infos")
                .filterIsInstance<RelayExtraInfoDescriptor>()
                .forEach { aggregator.add(it.fingerprint, it.publishedMillis, it.readHistory, it.writeHistory) }
            return aggregator.result()
        }

        fun descriptor(fingerprint: String, published: String, vararg histories: String) =
            "@type extra-info 1.0\nextra-info relay $fingerprint\npublished $published\n" +
                histories.joinToString("") { "$it\n" } +
                "router-signature\n-----BEGIN SIGNATURE-----\nAAAA\n-----END SIGNATURE-----\n"

        fun day(value: String) = LocalDate.parse(value)

        "a 24 hour interval counts for the day of its middle, repeated intervals count once" {
            val rows = aggregate(
                File(javaClass.getResource("/descriptors/extra-infos-overlapping.txt")!!.toURI()).readText(),
            )
            rows.filter { it.fingerprint == a }.map { Triple(it.day, it.readBytes, it.writtenBytes) } shouldBe listOf(
                Triple(day("2024-03-03"), 90L, 100L),
                Triple(day("2024-03-04"), 190L, 200L),
                Triple(day("2024-03-05"), 290L, 300L),
                Triple(day("2024-03-06"), 390L, 400L),
            )
        }

        "15 minute intervals are summed per day" {
            val rows = aggregate(
                File(javaClass.getResource("/descriptors/extra-infos-overlapping.txt")!!.toURI()).readText(),
            )
            rows.filter { it.fingerprint == b }.map { Triple(it.day, it.readBytes, it.writtenBytes) } shouldBe listOf(
                Triple(day("2024-03-05"), 10L, 100L),
            )
        }

        "an interval ending shortly after midnight counts for the day before" {
            val rows = aggregate(descriptor(a, "2024-03-06 04:00:00", "write-history 2024-03-06 03:00:00 (86400 s) 5"))
            rows.single().day shouldBe day("2024-03-05")
            rows.single().writtenBytes shouldBe 5
            rows.single().readBytes shouldBe 0
        }

        "values above what a relay can move are skipped instead of overflowing the day's sum" {
            val max = Long.MAX_VALUE
            val rows = aggregate(
                descriptor(
                    a,
                    "2024-03-06 04:00:00",
                    "write-history 2024-03-05 12:00:00 (900 s) $max,$max,7",
                    "read-history 2024-03-05 12:00:00 (900 s) 1,2,3",
                ),
            )
            rows.single().writtenBytes shouldBe 7
            rows.single().readBytes shouldBe 6
        }

        "after a restart, an overlapping interval of the same day is skipped" {
            val rows = aggregate(
                descriptor(a, "2024-03-06 23:00:00", "write-history 2024-03-06 22:00:00 (86400 s) 100") +
                    descriptor(a, "2024-03-07 01:00:00", "write-history 2024-03-06 20:00:00 (86400 s) 70"),
            )
            rows.single().writtenBytes shouldBe 100
        }

        "intervals over a day, negative values and invalid fingerprints are skipped" {
            aggregate(
                descriptor(a, "2024-03-06 23:00:00", "write-history 2024-03-06 22:00:00 (172800 s) 100") +
                    descriptor(b, "2024-03-06 23:00:00", "write-history 2024-03-06 22:00:00 (86400 s) -5"),
            ).map { it.writtenBytes }.filter { it != 0L }.shouldBeEmpty()
            val aggregator = DailyTrafficAggregator()
            aggregator.add("not-a-fingerprint", 0L, null, null)
            aggregator.add(null, 0L, null, null)
            aggregator.result().shouldBeEmpty()
        }

        "intervals far from the publication of the descriptor are skipped" {
            val rows = aggregate(
                descriptor(
                    a,
                    "2024-03-06 23:00:00",
                    // Daily intervals reaching back to 1901: only the last 14 days before the publication count
                    "write-history 2024-03-06 22:00:00 (86400 s) " + List(45_000) { "1" }.joinToString(","),
                    // Ends after the publication: only the interval that ended before it counts
                    "read-history 2024-03-08 22:00:00 (86400 s) 7,7,7",
                ),
            )
            rows.map { it.day } shouldBe (0L..13L).map { day("2024-02-22").plusDays(it) }
            rows.sumOf { it.writtenBytes } shouldBe 14L
            rows.single { it.readBytes > 0 }.run { day to readBytes } shouldBe (day("2024-03-06") to 7L)
        }

        "lowercase fingerprints are stored in upper case" {
            aggregate(descriptor(a.lowercase(), "2024-03-06 23:00:00", "write-history 2024-03-06 22:00:00 (86400 s) 1"))
                .single().fingerprint shouldBe a
        }
    })
