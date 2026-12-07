package org.tormap.controller

import io.kotest.core.spec.style.StringSpec
import org.hamcrest.Matchers.containsString
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.test.context.ActiveProfiles
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.header
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.tormap.database.repository.RelayDetailsRepository
import org.tormap.mockRelayDetails

@SpringBootTest(
    properties = [
        "app.http.cache.public.max-age-seconds=300",
        "springdoc.api-docs.enabled=true",
        "springdoc.swagger-ui.enabled=true",
    ],
)
@AutoConfigureMockMvc
@ActiveProfiles("test")
class HttpCachingConfigTest(private val mockMvc: MockMvc, private val relayDetailsRepository: RelayDetailsRepository) :
    StringSpec({
        val testRelay = relayDetailsRepository.save(
            mockRelayDetails().apply {
                familyId = 123L
            },
        )

        "GET /relay/location/days includes ETag header" {
            mockMvc.perform(get("/relay/location/days"))
                .andExpect(status().isOk)
                .andExpect(header().exists("ETag"))
        }

        "GET /relay/details/relay/{id} includes ETag header" {
            mockMvc.perform(get("/relay/details/relay/${testRelay.id}"))
                .andExpect(status().isOk)
                .andExpect(header().exists("ETag"))
        }

        "GET /relay/details/family/{id} includes ETag header" {
            mockMvc.perform(get("/relay/details/family/${testRelay.familyId}"))
                .andExpect(status().isOk)
                .andExpect(header().exists("ETag"))
        }

        "GET Lite pages include an ETag header and answer a matching If-None-Match with 304" {
            val etag = mockMvc.perform(get("/lite/as/3320"))
                .andExpect(status().isOk)
                .andExpect(header().exists("ETag"))
                .andReturn().response.getHeader("ETag")!!
            mockMvc.perform(get("/lite/as/3320").header("If-None-Match", etag))
                .andExpect(status().isNotModified)
        }

        "GET /relay/location/day/{day} does not include ETag header" {
            mockMvc.perform(get("/relay/location/day/2022-02-04"))
                .andExpect(status().isOk)
                .andExpect(header().doesNotExist("ETag"))
        }

        "GET /relay/location/days includes Cache-Control public max-age" {
            mockMvc.perform(get("/relay/location/days"))
                .andExpect(status().isOk)
                .andExpect(header().string("Cache-Control", containsString("public")))
                .andExpect(header().string("Cache-Control", containsString("max-age=300")))
        }

        "Lite pages and map images include Cache-Control public max-age" {
            listOf("/lite/", "/lite/map.png").forEach { path ->
                mockMvc.perform(get(path))
                    .andExpect(status().isOk)
                    .andExpect(header().string("Cache-Control", containsString("public")))
                    .andExpect(header().string("Cache-Control", containsString("max-age=300")))
            }
        }

        "GET / contains no-store (controller override wins)" {
            mockMvc.perform(get("/"))
                .andExpect(status().isOk)
                .andExpect(header().string("Cache-Control", containsString("no-store")))
                .andExpect(header().string("Cache-Control", org.hamcrest.Matchers.not(containsString("max-age=300"))))
        }

        "GET /openapi does not get caching headers from interceptor" {
            // Swagger and openapi are disabled by default and enabled for this test.
            mockMvc.perform(get("/openapi"))
                .andExpect(status().isOk)
                .andExpect(header().doesNotExist("Cache-Control"))
        }
    })
