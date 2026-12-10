package org.tormap.controller

import io.kotest.core.spec.style.StringSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.shouldNotBe
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.cache.CacheManager
import org.springframework.test.context.ActiveProfiles
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.content
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.tormap.config.CacheConfig
import org.tormap.database.entity.TorRelayFlag
import org.tormap.database.repository.RelayLocationRepositoryImpl
import org.tormap.mockRelayLocation
import java.math.BigDecimal
import java.time.LocalDate

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class TimelineV1ControllerTest(
    private val mockMvc: MockMvc,
    private val relayLocationRepository: RelayLocationRepositoryImpl,
    private val cacheManager: CacheManager,
) : StringSpec({
    beforeEach {
        relayLocationRepository.deleteAll()
        cacheManager.getCache(CacheConfig.API_V1_TIMELINE_PER_MONTH)?.clear()
        cacheManager.getCache(CacheConfig.API_V1_TIMELINE_FRAMES)?.clear()
        cacheManager.getCache(CacheConfig.RELAY_LOCATION_DISTINCT_DAYS)?.clear()
    }

    fun save(day: Int, letter: Char, flags: Set<TorRelayFlag> = emptySet(), latitude: String = "50") =
        relayLocationRepository.save(
            mockRelayLocation(LocalDate.of(2024, 3, day), letter, flags).apply {
                this.latitude = BigDecimal(latitude)
                longitude = BigDecimal("8.123456")
            },
        )

    "returns one entry per relay with its type and the days it was online as bits" {
        save(1, 'A', setOf(TorRelayFlag.Exit, TorRelayFlag.Guard))
        save(2, 'A', setOf(TorRelayFlag.Exit))
        save(31, 'A', setOf(TorRelayFlag.Exit))
        save(3, 'B', setOf(TorRelayFlag.Guard))
        save(3, 'C')
        // Other months are not included
        relayLocationRepository.save(mockRelayLocation(LocalDate.of(2024, 4, 1), 'D'))

        mockMvc.perform(get("/v1/timeline/2024-03"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.month").value("2024-03"))
            .andExpect(content().json("""{"types": [2, 1, 0]}"""))
            .andExpect(jsonPath("$.days[0]").value(1 or 2 or (1 shl 30)))
            .andExpect(jsonPath("$.days[1]").value(4))
            .andExpect(jsonPath("$.days[2]").value(4))
            .andExpect(jsonPath("$.latitudes[0]").value(50.0))
            .andExpect(jsonPath("$.longitudes[0]").value(8.12))
    }

    "a relay that moved or changed its type within the month has one entry per location and type" {
        save(1, 'A', latitude = "50")
        save(2, 'A', latitude = "51")
        save(3, 'A', setOf(TorRelayFlag.Guard), latitude = "51")

        mockMvc.perform(get("/v1/timeline/2024-03"))
            .andExpect(status().isOk)
            .andExpect(content().json("""{"latitudes": [50.0, 51.0, 51.0], "types": [0, 0, 1], "days": [1, 2, 4]}"""))
    }

    "caches months with relays only" {
        save(1, 'A')
        mockMvc.perform(get("/v1/timeline/2024-03")).andExpect(status().isOk)
        mockMvc.perform(get("/v1/timeline/2001-01"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.types.length()").value(0))
        val cache = cacheManager.getCache(CacheConfig.API_V1_TIMELINE_PER_MONTH)!!
        cache.get("2024-03") shouldNotBe null
        cache.get("2001-01") shouldBe null
    }

    "rejects malformed months" {
        listOf("2024-3", "+2024-03", "2024-13", "march").forEach {
            mockMvc.perform(get("/v1/timeline/$it")).andExpect(status().isBadRequest)
        }
    }

    "returns day frames merged per location and type" {
        save(1, 'A', setOf(TorRelayFlag.Exit))
        save(1, 'B', setOf(TorRelayFlag.Exit))
        save(2, 'B', setOf(TorRelayFlag.Exit))
        save(2, 'C')
        save(5, 'D', latitude = "51")

        mockMvc.perform(get("/v1/timeline/day/2024-03"))
            .andExpect(status().isOk)
            .andExpect(
                content().json(
                    """{"step": "day", "period": "2024-03", "frames": ["2024-03-01", "2024-03-02", "2024-03-05"],
                    "latitudes": [50.0, 50.0, 51.0], "types": [0, 2, 0], "online": [2, 3, 4]}""",
                ),
            )
    }

    "returns the first day with data of each week and of each month" {
        // Friday 1st, Monday 4th, Sunday 10th, Monday 11th
        listOf(1, 4, 10, 11).forEach { save(it, 'A') }
        relayLocationRepository.save(mockRelayLocation(LocalDate.of(2024, 5, 2), 'A'))
        relayLocationRepository.save(mockRelayLocation(LocalDate.of(2024, 5, 3), 'B'))

        mockMvc.perform(get("/v1/timeline/week/2024-Q1"))
            .andExpect(status().isOk)
            .andExpect(content().json("""{"frames": ["2024-03-01", "2024-03-04", "2024-03-11"], "online": [7]}"""))
        mockMvc.perform(get("/v1/timeline/month/2024"))
            .andExpect(status().isOk)
            .andExpect(content().json("""{"frames": ["2024-03-01", "2024-05-02"], "online": [1, 2]}"""))
    }

    "caches frames of periods with data only" {
        save(1, 'A')
        mockMvc.perform(get("/v1/timeline/month/2024")).andExpect(status().isOk)
        mockMvc.perform(get("/v1/timeline/month/2001"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.frames.length()").value(0))
        val cache = cacheManager.getCache(CacheConfig.API_V1_TIMELINE_FRAMES)!!
        cache.get("month/2024") shouldNotBe null
        cache.get("month/2001") shouldBe null
    }

    "rejects malformed steps and periods" {
        listOf("day/2024", "day/2024-3", "week/2024-03", "week/2024-Q5", "month/2024-03", "month/+2024", "year/2024")
            .forEach { mockMvc.perform(get("/v1/timeline/$it")).andExpect(status().isBadRequest) }
    }
})
