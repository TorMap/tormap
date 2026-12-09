package org.tormap.database.repository

import io.kotest.core.spec.style.StringSpec
import io.kotest.matchers.shouldBe
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.ActiveProfiles
import org.tormap.util.DailyRelayTraffic
import java.time.LocalDate

@SpringBootTest
@ActiveProfiles("test")
class RelayTrafficRepositoryTest(
    private val relayTrafficRepository: RelayTrafficRepository,
    private val consensusBandwidthWeightsRepository: ConsensusBandwidthWeightsRepository,
    private val jdbcTemplate: JdbcTemplate,
) : StringSpec({
    beforeEach {
        jdbcTemplate.update("DELETE FROM relay_traffic")
        jdbcTemplate.update("DELETE FROM consensus_bandwidth_weights")
    }

    val day = LocalDate.of(2024, 3, 5)
    val a = "A".repeat(40)
    val b = "B".repeat(40)

    "stores traffic and returns a day ordered by fingerprint" {
        relayTrafficRepository.upsertAll(
            listOf(
                DailyRelayTraffic(day, b, 3, 4),
                DailyRelayTraffic(day, a, 1, 2),
                DailyRelayTraffic(day.plusDays(1), a, 5, 6),
            ),
        )
        relayTrafficRepository.findAllByDay(day).map { Triple(it.fingerprint, it.readBytes, it.writtenBytes) } shouldBe
            listOf(Triple(a, 1L, 2L), Triple(b, 3L, 4L))
    }

    "a relay day that exists keeps the larger values" {
        relayTrafficRepository.upsertAll(listOf(DailyRelayTraffic(day, a, 10, 2)))
        relayTrafficRepository.upsertAll(listOf(DailyRelayTraffic(day, a, 5, 20)))
        val row = relayTrafficRepository.findAllByDay(day).single()
        row.readBytes shouldBe 10
        row.writtenBytes shouldBe 20
    }

    "returns the days of a relay in a range, oldest first" {
        relayTrafficRepository.upsertAll(
            (0L..4L).map { DailyRelayTraffic(day.plusDays(it), a, it, it) } + DailyRelayTraffic(day, b, 9, 9),
        )
        relayTrafficRepository.findAllByFingerprint(a, day.plusDays(1), day.plusDays(3)).map { it.day } shouldBe
            listOf(day.plusDays(1), day.plusDays(2), day.plusDays(3))
    }

    "stores 7,000 relays in one call" {
        val rows = (0 until 7_000).map { DailyRelayTraffic(day, it.toString().padStart(40, '0'), 1, 1) }
        relayTrafficRepository.upsertAll(rows)
        relayTrafficRepository.findAllByDay(day).size shouldBe 7_000
    }

    "keeps the bandwidth weights of the first consensus of a day" {
        consensusBandwidthWeightsRepository.findByDay(day) shouldBe null
        consensusBandwidthWeightsRepository.insertIfAbsent(day, mapOf("Wmm" to 10000, "Wgg" to 5869))
        consensusBandwidthWeightsRepository.insertIfAbsent(day, mapOf("Wgg" to 1))
        consensusBandwidthWeightsRepository.findByDay(day) shouldBe mapOf("Wgg" to 5869, "Wmm" to 10000)
    }

    "parses and formats bandwidth weights" {
        val text = ConsensusBandwidthWeightsRepository.formatWeights(mapOf("Wmm" to 10000, "Wbd" to 0))
        text shouldBe "Wbd=0 Wmm=10000"
        ConsensusBandwidthWeightsRepository.parseWeights("$text broken Wx=nan") shouldBe
            mapOf("Wbd" to 0, "Wmm" to 10000)
    }
})
