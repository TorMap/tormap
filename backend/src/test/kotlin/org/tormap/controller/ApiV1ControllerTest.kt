package org.tormap.controller

import io.kotest.core.spec.style.StringSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.shouldNotBe
import org.hamcrest.Matchers.contains
import org.hamcrest.Matchers.greaterThan
import org.hamcrest.Matchers.lessThanOrEqualTo
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.cache.CacheManager
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.ActiveProfiles
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.content
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.header
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.tormap.config.CacheConfig
import org.tormap.database.entity.TorRelayFlag
import org.tormap.database.repository.ConsensusBandwidthWeightsRepository
import org.tormap.database.repository.RelayDetailsRepositoryImpl
import org.tormap.database.repository.RelayLocationRepositoryImpl
import org.tormap.database.repository.RelayTrafficRepository
import org.tormap.mockRelayDetails
import org.tormap.mockRelayLocation
import org.tormap.util.DailyRelayTraffic
import java.time.LocalDate

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ApiV1ControllerTest(
    private val mockMvc: MockMvc,
    private val relayLocationRepository: RelayLocationRepositoryImpl,
    private val relayDetailsRepository: RelayDetailsRepositoryImpl,
    private val cacheManager: CacheManager,
    private val consensusBandwidthWeightsRepository: ConsensusBandwidthWeightsRepository,
    private val relayTrafficRepository: RelayTrafficRepository,
    private val jdbcTemplate: JdbcTemplate,
) : StringSpec({
    val day = LocalDate.of(2024, 3, 5)
    val fingerprintA = "A".repeat(40)

    beforeEach {
        relayLocationRepository.deleteAll()
        relayDetailsRepository.deleteAll()
        jdbcTemplate.update("DELETE FROM relay_traffic")
        jdbcTemplate.update("DELETE FROM consensus_bandwidth_weights")
        listOf(
            CacheConfig.RELAY_LOCATION_DISTINCT_DAYS,
            CacheConfig.RELAY_DAILY_COUNTS,
            CacheConfig.API_V1_RELAYS_PER_DAY,
            CacheConfig.AUTONOMOUS_SYSTEMS_PER_MONTH,
            CacheConfig.API_V1_FAMILIES_PER_MONTH,
            CacheConfig.API_V1_TRAFFIC_PER_DAY,
        ).forEach { cacheManager.getCache(it)?.clear() }
    }

    fun saveRelayA(familyId: Long? = null, familyKeys: String? = null): Long {
        relayLocationRepository.save(
            mockRelayLocation(day, 'A', setOf(TorRelayFlag.Exit, TorRelayFlag.Guard), consensusWeight = 42),
        )
        val details = mockRelayDetails('A').apply {
            month = "2024-03"
            // A loopback address keeps reverse DNS lookups local
            address = "127.0.0.1"
            autonomousSystemNumber = 24940
            this.familyId = familyId
            this.familyKeys = familyKeys
        }
        return relayDetailsRepository.save(details).id!!
    }

    "lists the days with relays" {
        saveRelayA()
        relayLocationRepository.save(mockRelayLocation(day.minusDays(1), 'B'))
        mockMvc.perform(get("/v1/days"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.length()").value(2))
            .andExpect(jsonPath("$[0]").value("2024-03-04"))
            .andExpect(jsonPath("$[1]").value("2024-03-05"))
    }

    "lists the relays of a day with fingerprint and flag names, without internal IDs" {
        saveRelayA(familyId = 7)
        mockMvc.perform(get("/v1/days/2024-03-05/relays"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.length()").value(1))
            .andExpect(jsonPath("$[0].fingerprint").value(fingerprintA))
            .andExpect(jsonPath("$[0].detailsId").doesNotExist())
            .andExpect(jsonPath("$[0].nickname").value("A"))
            .andExpect(jsonPath("$[0].country").value("DE"))
            .andExpect(jsonPath("$[0].flags.length()").value(2))
            .andExpect(jsonPath("$[0].flags[0]").value("Exit"))
            .andExpect(jsonPath("$[0].flags[1]").value("Guard"))
            .andExpect(jsonPath("$[0].consensusWeight").value(42))
            .andExpect(jsonPath("$[0].autonomousSystemNumber").value(24940))
            .andExpect(jsonPath("$[0].familyId").value(7))
            .andExpect(jsonPath("$[0].bandwidthObserved").value(60223))
    }

    "relays without server descriptor in the month have no observed bandwidth" {
        relayLocationRepository.save(mockRelayLocation(day, 'B'))
        mockMvc.perform(get("/v1/days/2024-03-05/relays"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$[0].bandwidthObserved").isEmpty)
    }

    "returns the bandwidth weights of a day" {
        consensusBandwidthWeightsRepository.insertIfAbsent(day, mapOf("Wgg" to 5869, "Wmm" to 10000))
        mockMvc.perform(get("/v1/days/2024-03-05/bandwidth-weights"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.day").value("2024-03-05"))
            .andExpect(jsonPath("$.scale").value(10000))
            .andExpect(jsonPath("$.weights.Wgg").value(5869))
            .andExpect(jsonPath("$.weights.Wmm").value(10000))
        mockMvc.perform(get("/v1/days/2024-03-04/bandwidth-weights")).andExpect(status().isNotFound)
        mockMvc.perform(get("/v1/days/2024-3-4/bandwidth-weights")).andExpect(status().isBadRequest)
    }

    "returns the traffic of a day and of a relay" {
        saveRelayA()
        relayTrafficRepository.upsertAll(
            listOf(
                DailyRelayTraffic(day, fingerprintA, 10, 20),
                DailyRelayTraffic(day.plusDays(1), fingerprintA, 11, 21),
                DailyRelayTraffic(day.plusMonths(1), fingerprintA, 12, 22),
            ),
        )
        mockMvc.perform(get("/v1/days/2024-03-05/traffic"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.length()").value(1))
            .andExpect(jsonPath("$[0].fingerprint").value(fingerprintA))
            .andExpect(jsonPath("$[0].readBytes").value(10))
            .andExpect(jsonPath("$[0].writtenBytes").value(20))
        // Without a month, the latest month with relays (2024-03)
        mockMvc.perform(get("/v1/relays/${fingerprintA.lowercase()}/traffic"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.length()").value(2))
            .andExpect(jsonPath("$[1].day").value("2024-03-06"))
            .andExpect(jsonPath("$[1].writtenBytes").value(21))
        mockMvc.perform(get("/v1/relays/$fingerprintA/traffic?month=2024-04"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.length()").value(1))
        mockMvc.perform(get("/v1/relays/abc/traffic")).andExpect(status().isBadRequest)
        mockMvc.perform(get("/v1/relays/$fingerprintA/traffic?month=2024-4")).andExpect(status().isBadRequest)
        mockMvc.perform(get("/v1/days/x/traffic")).andExpect(status().isBadRequest)
    }

    "days without relays are not cached" {
        mockMvc.perform(get("/v1/days/2001-01-01/relays"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.length()").value(0))
        cacheManager.getCache(CacheConfig.API_V1_RELAYS_PER_DAY)!!.get("2001-01-01") shouldBe null
    }

    "days with relays are cached" {
        saveRelayA()
        mockMvc.perform(get("/v1/days/2024-03-05/relays")).andExpect(status().isOk)
        cacheManager.getCache(CacheConfig.API_V1_RELAYS_PER_DAY)!!.get("2024-03-05") shouldNotBe null
    }

    "answers a request with the ETag of the day with 304 Not Modified" {
        saveRelayA()
        val eTag = mockMvc.perform(get("/v1/days/2024-03-05/relays"))
            .andExpect(status().isOk)
            .andReturn().response.getHeader("ETag")
        eTag shouldNotBe null
        eTag!!.startsWith("W/\"") shouldBe true
        mockMvc.perform(get("/v1/days/2024-03-05/relays").header("If-None-Match", eTag))
            .andExpect(status().isNotModified)
            .andExpect(header().string("ETag", eTag))
            .andExpect(content().string(""))
        mockMvc.perform(get("/v1/days/2024-03-05/relays").header("If-None-Match", "W/\"other\""))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.length()").value(1))
    }

    "the ETag of a day changes with its relays and stays the same when the cache is filled again" {
        saveRelayA()
        fun eTag() = mockMvc.perform(get("/v1/days/2024-03-05/relays")).andReturn().response.getHeader("ETag")
        val first = eTag()
        cacheManager.getCache(CacheConfig.API_V1_RELAYS_PER_DAY)!!.clear()
        eTag() shouldBe first
        relayLocationRepository.save(mockRelayLocation(day, 'B'))
        cacheManager.getCache(CacheConfig.API_V1_RELAYS_PER_DAY)!!.clear()
        eTag() shouldNotBe first
    }

    "returns relay details by fingerprint in any case, for the latest month by default" {
        saveRelayA(familyId = 7, familyKeys = "ed25519:one, ed25519:two")
        mockMvc.perform(get("/v1/relays/${fingerprintA.lowercase()}"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.fingerprint").value(fingerprintA))
            .andExpect(jsonPath("$.month").value("2024-03"))
            .andExpect(jsonPath("$.familyId").value(7))
            .andExpect(jsonPath("$.familyKeys[0]").value("ed25519:one"))
            .andExpect(jsonPath("$.familyKeys[1]").value("ed25519:two"))
            .andExpect(jsonPath("$.id").doesNotExist())
        mockMvc.perform(get("/v1/relays/$fingerprintA").param("month", "2024-03"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.fingerprint").value(fingerprintA))
    }

    "an internal details ID is not a relay identifier" {
        val id = saveRelayA()
        mockMvc.perform(get("/v1/relays/$id")).andExpect(status().isBadRequest)
    }

    "an unknown fingerprint or month is not found" {
        saveRelayA()
        mockMvc.perform(get("/v1/relays/${"B".repeat(40)}")).andExpect(status().isNotFound)
        mockMvc.perform(get("/v1/relays/$fingerprintA").param("month", "2024-02")).andExpect(status().isNotFound)
    }

    "a fingerprint lookup without any data is not found" {
        mockMvc.perform(get("/v1/relays/$fingerprintA")).andExpect(status().isNotFound)
    }

    listOf("abc", "A".repeat(39), "A".repeat(41), "G".repeat(40)).forEach { fingerprint ->
        "a malformed fingerprint '$fingerprint' is a bad request" {
            mockMvc.perform(get("/v1/relays/$fingerprint")).andExpect(status().isBadRequest)
        }
    }

    "lists the months of a relay, oldest first" {
        saveRelayA(familyId = 7)
        relayDetailsRepository.save(
            mockRelayDetails('A').apply {
                month = "2024-01"
                this.day = LocalDate.of(2024, 1, 20)
                nickname = "OldName"
                address = "192.0.2.1"
                platform =
                    "Tor 0.4.7"
            },
        )
        relayDetailsRepository.save(mockRelayDetails('B').apply { month = "2024-02" })
        mockMvc.perform(get("/v1/relays/${fingerprintA.lowercase()}/months"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.length()").value(2))
            .andExpect(jsonPath("$[0].month").value("2024-01"))
            .andExpect(jsonPath("$[0].day").value("2024-01-20"))
            .andExpect(jsonPath("$[0].nickname").value("OldName"))
            .andExpect(jsonPath("$[0].address").value("192.0.2.1"))
            .andExpect(jsonPath("$[0].platform").value("Tor 0.4.7"))
            .andExpect(jsonPath("$[0].familyId").isEmpty)
            .andExpect(jsonPath("$[1].month").value("2024-03"))
            .andExpect(jsonPath("$[1].nickname").value("A"))
            .andExpect(jsonPath("$[1].autonomousSystemNumber").value(24940))
            .andExpect(jsonPath("$[1].familyId").value(7))
            .andExpect(jsonPath("$[1].id").doesNotExist())
    }

    "the months of an unknown relay are not found, a malformed fingerprint is a bad request" {
        mockMvc.perform(get("/v1/relays/$fingerprintA/months")).andExpect(status().isNotFound)
        mockMvc.perform(get("/v1/relays/abc/months")).andExpect(status().isBadRequest)
    }

    "lists family members by fingerprint and nickname only" {
        saveRelayA(familyId = 7)
        mockMvc.perform(get("/v1/families/7"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.length()").value(1))
            .andExpect(jsonPath("$[0].id").doesNotExist())
            .andExpect(jsonPath("$[0].fingerprint").value(fingerprintA))
            .andExpect(jsonPath("$[0].nickname").value("A"))
            .andExpect(jsonPath("$[0].address").doesNotExist())
    }

    "lists the families of a month with their members and autonomous systems" {
        saveRelayA(familyId = 7)
        relayDetailsRepository.save(
            mockRelayDetails('B').apply {
                month = "2024-03"
                familyId = 7
                autonomousSystemNumber = 24940
                autonomousSystemName = "Hetzner"
            },
        )
        relayDetailsRepository.save(
            mockRelayDetails('C').apply {
                month = "2024-03"
                familyId = 9
            },
        )
        relayDetailsRepository.save(mockRelayDetails('D').apply { month = "2024-03" })
        relayDetailsRepository.save(
            mockRelayDetails('E').apply {
                month = "2024-04"
                familyId = 11
            },
        )
        mockMvc.perform(get("/v1/families").param("month", "2024-03"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.length()").value(2))
            .andExpect(jsonPath("$[0].id").value(7))
            .andExpect(jsonPath("$[0].members.length()").value(2))
            .andExpect(jsonPath("$[0].members[0].fingerprint").value(fingerprintA))
            .andExpect(jsonPath("$[0].members[1].nickname").value("B"))
            .andExpect(jsonPath("$[0].autonomousSystems.length()").value(1))
            .andExpect(jsonPath("$[0].autonomousSystems[0].number").value(24940))
            .andExpect(jsonPath("$[1].id").value(9))
            .andExpect(jsonPath("$[1].autonomousSystems.length()").value(0))
    }

    "the families of a month need a well-formed month, and months without families are not cached" {
        mockMvc.perform(get("/v1/families")).andExpect(status().isBadRequest)
        mockMvc.perform(get("/v1/families").param("month", "+02024-03")).andExpect(status().isBadRequest)
        mockMvc.perform(get("/v1/families").param("month", "2001-01"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.length()").value(0))
        cacheManager.getCache(CacheConfig.API_V1_FAMILIES_PER_MONTH)!!.get("2001-01") shouldBe null
    }

    "lists the autonomous systems of a month" {
        saveRelayA()
        mockMvc.perform(get("/v1/autonomous-systems/2024-03"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$[0].number").value(24940))
    }

    "limits daily counts to a range of days" {
        saveRelayA()
        relayLocationRepository.save(mockRelayLocation(day.minusDays(1), 'B'))
        mockMvc.perform(get("/v1/statistics/daily-counts"))
            .andExpect(jsonPath("$.length()").value(2))
        mockMvc.perform(get("/v1/statistics/daily-counts").param("from", "2024-03-05"))
            .andExpect(jsonPath("$.length()").value(1))
            .andExpect(jsonPath("$[0].day").value("2024-03-05"))
        mockMvc.perform(get("/v1/statistics/daily-counts").param("to", "2024-03-04"))
            .andExpect(jsonPath("$.length()").value(1))
            .andExpect(jsonPath("$[0].day").value("2024-03-04"))
        mockMvc.perform(get("/v1/statistics/daily-counts").param("from", "2024-03-06").param("to", "2024-03-05"))
            .andExpect(status().isBadRequest)
    }

    "country usage of a day without estimates is an empty list" {
        mockMvc.perform(get("/v1/country-usage/2024-03-05"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.length()").value(0))
    }

    "country statistics of a day have the population and internet users of that year or earlier" {
        mockMvc.perform(get("/v1/country-statistics/2024-03-05"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.length()").value(greaterThan(150)))
            .andExpect(jsonPath("$[?(@.country == 'DE')].population").value(contains(greaterThan(70_000_000))))
            .andExpect(jsonPath("$[?(@.country == 'DE')].populationYear").value(contains(lessThanOrEqualTo(2024))))
            .andExpect(jsonPath("$[?(@.country == 'DE')].internetUsersPercent").value(contains(greaterThan(50.0))))
        mockMvc.perform(get("/v1/country-statistics/2007-10-27"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$[?(@.country == 'DE')].populationYear").value(contains(2007)))
    }

    "lists the bundled events with their source until the first download" {
        val china = "$[?(@.id == '2009-09-china-blocks-public-relays')]"
        mockMvc.perform(get("/v1/events"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$china.from").value("2009-09-24"))
            .andExpect(jsonPath("$china.to").value("2009-09-25"))
            .andExpect(jsonPath("$china.countries[0]").value("CN"))
            .andExpect(jsonPath("$china.links[0]").value("https://blog.torproject.org/tor-partially-blocked-china/"))
            .andExpect(jsonPath("$china.source.name").value("TorMap"))
    }

    // Years outside 1000..9999 parse and print canonically, but PostgreSQL can not store all of them
    listOf(
        "abc",
        "2024-13-01",
        "2024-02-30",
        "2024-5-1",
        "+0002024-05-01",
        "-5000-01-01",
        "+999999999-12-31",
    ).forEach { day ->
        "a malformed day '$day' is a bad request on every endpoint that takes a day" {
            mockMvc.perform(get("/v1/days/$day/relays")).andExpect(status().isBadRequest)
            mockMvc.perform(get("/v1/days/$day/traffic")).andExpect(status().isBadRequest)
            mockMvc.perform(get("/v1/days/$day/bandwidth-weights")).andExpect(status().isBadRequest)
            mockMvc.perform(get("/v1/country-usage/$day")).andExpect(status().isBadRequest)
            mockMvc.perform(get("/v1/country-statistics/$day")).andExpect(status().isBadRequest)
            mockMvc.perform(get("/v1/statistics/daily-counts").param("from", day)).andExpect(status().isBadRequest)
        }
    }

    listOf("abc", "2024-13", "2024-5", "+002024-05", "-5000-01", "+999999999-12").forEach { month ->
        "a malformed month '$month' is a bad request" {
            mockMvc.perform(get("/v1/autonomous-systems/$month")).andExpect(status().isBadRequest)
            mockMvc.perform(get("/v1/relays/$fingerprintA").param("month", month)).andExpect(status().isBadRequest)
            mockMvc.perform(get("/v1/relays/$fingerprintA/traffic").param("month", month))
                .andExpect(status().isBadRequest)
            mockMvc.perform(get("/v1/timeline/$month")).andExpect(status().isBadRequest)
        }
    }

    "the API is read-only" {
        mockMvc.perform(post("/v1/days")).andReturn().response.status shouldBe 403
    }
})
