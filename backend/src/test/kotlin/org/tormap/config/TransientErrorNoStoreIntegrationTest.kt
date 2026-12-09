package org.tormap.config

import io.kotest.core.spec.style.StringSpec
import io.kotest.matchers.shouldBe
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.context.TestComponent
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.context.annotation.Import
import org.springframework.dao.DataAccessResourceFailureException
import org.springframework.test.context.ActiveProfiles
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse

/**
 * Runs on a real server, because an exception that leaves the handler only becomes a 500 in Tomcat, which then renders
 * the error page. MockMvc would rethrow the exception instead.
 */
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = ["app.http.cache.public.max-age-seconds=300"],
)
@Import(TransientErrorNoStoreIntegrationTest.FailingController::class)
@ActiveProfiles("test")
class TransientErrorNoStoreIntegrationTest(@LocalServerPort private val port: Int) :
    StringSpec({
        "a 500 from an exception that leaves the handler is not stored by shared caches" {
            val request = HttpRequest.newBuilder(URI.create("http://localhost:$port$FAILING_PATH")).GET().build()
            val response = HttpClient.newHttpClient().use { it.send(request, HttpResponse.BodyHandlers.ofString()) }

            response.statusCode() shouldBe 500
            response.headers().allValues("Cache-Control") shouldBe listOf("no-store")
        }
    }) {
    // TestComponent keeps component scanning in other tests from finding it, only @Import above registers it
    @TestComponent
    @RestController
    class FailingController {
        @GetMapping(FAILING_PATH)
        fun fail(): String = throw DataAccessResourceFailureException("database unavailable")
    }

    companion object {
        const val FAILING_PATH = "/v1/test/failing"
    }
}
