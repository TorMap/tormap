package org.tormap.config

import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.StringSpec
import io.kotest.matchers.shouldBe
import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletResponse
import org.springframework.http.HttpHeaders
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.mock.web.MockHttpServletResponse

class TransientErrorNoStoreFilterTest :
    StringSpec({
        val filter = TransientErrorNoStoreFilter()
        val publicCache = "max-age=300, public"

        fun cacheControlAfter(respond: (HttpServletResponse) -> Unit): String? {
            val response = MockHttpServletResponse().apply { setHeader(HttpHeaders.CACHE_CONTROL, publicCache) }
            filter.doFilter(
                MockHttpServletRequest("GET", "/v1/search/relays"),
                response,
                FilterChain { _, wrapped -> respond(wrapped as HttpServletResponse) },
            )
            return response.getHeader(HttpHeaders.CACHE_CONTROL)
        }

        "a busy or failing response is not stored by shared caches" {
            cacheControlAfter { it.status = 429 } shouldBe "no-store"
            cacheControlAfter { it.status = 503 } shouldBe "no-store"
            cacheControlAfter { it.sendError(503, "Too many map images are being drawn.") } shouldBe "no-store"
            cacheControlAfter { it.sendError(500) } shouldBe "no-store"
        }

        "an exception that leaves the handler is not stored by shared caches" {
            val response = MockHttpServletResponse().apply { setHeader(HttpHeaders.CACHE_CONTROL, publicCache) }
            shouldThrow<IllegalStateException> {
                filter.doFilter(
                    MockHttpServletRequest("GET", "/v1/days/2024-05-01/relays"),
                    response,
                    FilterChain { _, _ -> throw IllegalStateException("database unavailable") },
                )
            }
            response.getHeader(HttpHeaders.CACHE_CONTROL) shouldBe "no-store"
        }

        "successful and deterministic responses keep the public header" {
            cacheControlAfter { it.status = 200 } shouldBe publicCache
            cacheControlAfter { it.status = 304 } shouldBe publicCache
            cacheControlAfter { it.status = 400 } shouldBe publicCache
            cacheControlAfter { it.sendError(404) } shouldBe publicCache
        }
    })
