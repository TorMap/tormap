package org.tormap.controller

import io.kotest.core.spec.style.StringSpec
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.test.context.ActiveProfiles
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.tormap.database.repository.RelayDetailsRepositoryImpl
import org.tormap.mockRelayDetails
import java.time.LocalDate

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ApiV1SearchTest(private val mockMvc: MockMvc, private val relayDetailsRepository: RelayDetailsRepositoryImpl) :
    StringSpec({
        val fingerprintA = "ABCD" + "0".repeat(36)
        val fingerprintB = "ABCE" + "0".repeat(36)
        val fingerprintC = "F".repeat(40)

        fun save(
            fingerprint: String,
            month: String,
            nickname: String,
            address: String,
            autonomousSystemNumber: Int? = null,
            autonomousSystemName: String? = null,
        ) {
            relayDetailsRepository.save(
                mockRelayDetails().apply {
                    this.fingerprint = fingerprint
                    this.month = month
                    this.day = LocalDate.parse("$month-15")
                    this.nickname = nickname
                    this.address = address
                    this.autonomousSystemNumber = autonomousSystemNumber
                    this.autonomousSystemName = autonomousSystemName
                },
            )
        }

        fun search(vararg parameters: Pair<String, String>): MockHttpServletRequestBuilder =
            parameters.fold(get("/v1/search/relays")) { request, (name, value) -> request.param(name, value) }

        beforeEach {
            relayDetailsRepository.deleteAll()
            save(fingerprintA, "2023-11", "OldName", "192.0.2.1", 24940, "Hetzner Online GmbH")
            save(fingerprintA, "2024-01", "MyRelay", "192.0.2.1", 24940, "Hetzner Online GmbH")
            save(fingerprintA, "2024-02", "MyRelay", "198.51.100.7", 16276, "OVH SAS")
            save(fingerprintB, "2024-01", "OtherRelay", "192.0.2.10")
            save(fingerprintC, "2023-05", "myrelay2", "203.0.113.5", 24940, "Hetzner Online GmbH")
        }

        "finds a relay by nickname ignoring case, with the months it matched and its latest values" {
            mockMvc.perform(search("nickname" to "myrelay"))
                .andExpect(status().isOk)
                .andExpect(jsonPath("$.relays.length()").value(1))
                .andExpect(jsonPath("$.relays[0].fingerprint").value(fingerprintA))
                .andExpect(jsonPath("$.relays[0].nickname").value("MyRelay"))
                .andExpect(jsonPath("$.relays[0].address").value("198.51.100.7"))
                .andExpect(jsonPath("$.relays[0].autonomousSystemNumber").value(16276))
                .andExpect(jsonPath("$.relays[0].autonomousSystemName").value("OVH SAS"))
                .andExpect(jsonPath("$.relays[0].months.length()").value(2))
                .andExpect(jsonPath("$.relays[0].months[0]").value("2024-01"))
                .andExpect(jsonPath("$.relays[0].firstMonth").value("2024-01"))
                .andExpect(jsonPath("$.relays[0].lastMonth").value("2024-02"))
                .andExpect(jsonPath("$.relays[0].day").value("2024-02-15"))
                .andExpect(jsonPath("$.hasMore").value(false))
                .andExpect(jsonPath("$.offset").value(0))
                .andExpect(jsonPath("$.limit").value(50))
        }

        "finds nicknames with wildcards, the most recently seen relay first" {
            mockMvc.perform(search("nickname" to "*relay*"))
                .andExpect(jsonPath("$.relays.length()").value(3))
                .andExpect(jsonPath("$.relays[0].fingerprint").value(fingerprintA))
                .andExpect(jsonPath("$.relays[1].fingerprint").value(fingerprintB))
                .andExpect(jsonPath("$.relays[2].fingerprint").value(fingerprintC))
            mockMvc.perform(search("nickname" to "myrelay?"))
                .andExpect(jsonPath("$.relays.length()").value(1))
                .andExpect(jsonPath("$.relays[0].fingerprint").value(fingerprintC))
        }

        "finds relays by fingerprint prefix or the whole fingerprint" {
            mockMvc.perform(search("fingerprint" to "abc"))
                .andExpect(status().isBadRequest)
                .andExpect(jsonPath("$.message").value("The fingerprint must be 4 to 40 hexadecimal characters."))
            mockMvc.perform(search("fingerprint" to "abcd"))
                .andExpect(jsonPath("$.relays.length()").value(1))
                .andExpect(jsonPath("$.relays[0].fingerprint").value(fingerprintA))
            mockMvc.perform(search("fingerprint" to "ABCD"))
                .andExpect(jsonPath("$.relays[0].months.length()").value(3))
            mockMvc.perform(search("fingerprint" to "\$FFFF"))
                .andExpect(jsonPath("$.relays.length()").value(1))
                .andExpect(jsonPath("$.relays[0].fingerprint").value(fingerprintC))
            mockMvc.perform(search("fingerprint" to fingerprintB.lowercase()))
                .andExpect(jsonPath("$.relays.length()").value(1))
                .andExpect(jsonPath("$.relays[0].fingerprint").value(fingerprintB))
        }

        "finds relays by exact address or a prefix of whole octets" {
            mockMvc.perform(search("address" to "192.0.2.1"))
                .andExpect(jsonPath("$.relays.length()").value(1))
                .andExpect(jsonPath("$.relays[0].fingerprint").value(fingerprintA))
                // Only the months with that address
                .andExpect(jsonPath("$.relays[0].months.length()").value(2))
                .andExpect(jsonPath("$.relays[0].lastMonth").value("2024-01"))
                .andExpect(jsonPath("$.relays[0].nickname").value("MyRelay"))
            mockMvc.perform(search("address" to "192.0.2."))
                .andExpect(jsonPath("$.relays.length()").value(2))
            mockMvc.perform(search("address" to "192."))
                .andExpect(jsonPath("$.relays.length()").value(2))
            mockMvc.perform(search("address" to "192.0.2.1."))
                .andExpect(status().isBadRequest)
        }

        "finds relays by autonomous system and combines criteria" {
            mockMvc.perform(search("as" to "AS24940"))
                .andExpect(jsonPath("$.relays.length()").value(2))
            mockMvc.perform(search("as" to "24940", "nickname" to "myrelay"))
                .andExpect(jsonPath("$.relays.length()").value(1))
                .andExpect(jsonPath("$.relays[0].months.length()").value(1))
                .andExpect(jsonPath("$.relays[0].nickname").value("MyRelay"))
        }

        "limits a search to a range of months" {
            mockMvc.perform(search("as" to "24940", "from" to "2023-06", "to" to "2023-12"))
                .andExpect(jsonPath("$.relays.length()").value(1))
                .andExpect(jsonPath("$.relays[0].nickname").value("OldName"))
            mockMvc.perform(search("as" to "24940", "to" to "2023-05"))
                .andExpect(jsonPath("$.relays.length()").value(1))
                .andExpect(jsonPath("$.relays[0].fingerprint").value(fingerprintC))
            mockMvc.perform(search("as" to "24940", "from" to "2024-02", "to" to "2024-01"))
                .andExpect(status().isBadRequest)
        }

        "pages through the results" {
            mockMvc.perform(search("nickname" to "*relay*", "limit" to "2"))
                .andExpect(jsonPath("$.relays.length()").value(2))
                .andExpect(jsonPath("$.relays[1].fingerprint").value(fingerprintB))
                .andExpect(jsonPath("$.hasMore").value(true))
            mockMvc.perform(search("nickname" to "*relay*", "limit" to "2", "offset" to "2"))
                .andExpect(jsonPath("$.relays.length()").value(1))
                .andExpect(jsonPath("$.relays[0].fingerprint").value(fingerprintC))
                .andExpect(jsonPath("$.hasMore").value(false))
                .andExpect(jsonPath("$.offset").value(2))
            mockMvc.perform(search("nickname" to "relay", "limit" to "101")).andExpect(status().isBadRequest)
            mockMvc.perform(search("nickname" to "relay", "offset" to "1000")).andExpect(status().isBadRequest)
            mockMvc.perform(search("nickname" to "relay", "limit" to "x")).andExpect(status().isBadRequest)
        }

        "an empty result is not an error" {
            mockMvc.perform(search("nickname" to "nobody"))
                .andExpect(status().isOk)
                .andExpect(jsonPath("$.relays.length()").value(0))
                .andExpect(jsonPath("$.hasMore").value(false))
        }

        "a search needs a criterion" {
            mockMvc.perform(get("/v1/search/relays")).andExpect(status().isBadRequest)
            mockMvc.perform(search("from" to "2024-01")).andExpect(status().isBadRequest)
            mockMvc.perform(search("nickname" to "a%b")).andExpect(status().isBadRequest)
        }
    })
