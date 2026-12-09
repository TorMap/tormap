package org.tormap.service

import com.sun.net.httpserver.HttpServer
import io.kotest.core.spec.style.StringSpec
import io.kotest.matchers.collections.shouldNotBeEmpty
import io.kotest.matchers.longs.shouldBeLessThan
import io.kotest.matchers.shouldBe
import org.tormap.config.value.RelayEventsConfig
import java.io.File
import java.net.InetSocketAddress
import java.time.Duration
import java.util.concurrent.Executors

class RelayEventServiceTest :
    StringSpec({
        val responses = mutableMapOf<String, Pair<Int, ByteArray>>()

        // A local stand-in for GitHub and Tor Metrics
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            // A server that sends the headers and the start of the body, then stops sending
            createContext("/stalled") { exchange ->
                exchange.sendResponseHeaders(200, 0)
                exchange.responseBody.write("<feed".toByteArray())
                exchange.responseBody.flush()
                Thread.sleep(30_000)
                exchange.close()
            }
            createContext("/") { exchange ->
                val (status, body) = responses[exchange.requestURI.path] ?: (404 to ByteArray(0))
                if (status in 300..399) exchange.responseHeaders.add("Location", "https://example.com/")
                exchange.sendResponseHeaders(status, if (body.isEmpty()) -1 else body.size.toLong())
                if (body.isNotEmpty()) exchange.responseBody.write(body)
                exchange.close()
            }
            executor = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
            start()
        }
        val baseUrl = "http://127.0.0.1:${server.address.port}"
        val feed = RelayEventServiceTest::class.java.getResource("/events/news.atom")!!.readBytes()

        fun service(
            maxFeedBytes: Long = 1_000_000,
            feedPath: String = "/news.atom",
            requestTimeout: Duration = Duration.ofSeconds(5),
        ) = RelayEventService(
            RelayEventsConfig(
                curatedUrl = "$baseUrl/events.json",
                torMetricsFeedUrl = "$baseUrl$feedPath",
                torMetricsProtocols = setOf("relay", "OR", "exit"),
                maxFeedBytes = maxFeedBytes,
                connectTimeout = Duration.ofSeconds(2),
                requestTimeout = requestTimeout,
            ),
        )

        fun curated(id: String, hidden: String = "") = """
            {"events": [{"id": "$id", "title": "Test", "from": "2020-01-01", "to": null, "countries": ["DE"],
              "links": ["https://example.com/"]}],
             "hiddenTorMetricsEntries": [$hidden]}
        """.toByteArray()

        beforeEach {
            responses.clear()
        }

        afterSpec {
            server.stop(0)
        }

        "starts with the list bundled in the image" {
            val bundledIds = Regex("\"id\": \"([^\"]+)\"").findAll(File("../data/events.json").readText())
                .map { it.groupValues[1] }.toList()
            bundledIds.shouldNotBeEmpty()
            service().getEvents().map { it.id }.toSet() shouldBe bundledIds.toSet()
        }

        "loads the curated list and the relay entries of the Tor Metrics timeline" {
            responses["/events.json"] =
                200 to curated("from-repo", "\"https://metrics.torproject.org/news.atom#2021-12-22Increase1\"")
            responses["/news.atom"] = 200 to feed
            val service = service()
            service.refresh()

            val events = service.getEvents()
            // Oldest first, the snowflake entry is left out and the Finland entry is hidden
            events.map { it.id } shouldBe listOf(
                "https://metrics.torproject.org/news.atom#2017-08-27Short-lived3",
                "from-repo",
                "https://metrics.torproject.org/news.atom#2023-11-16Removal12",
            )
            events[1].source shouldBe RelayEventService.CURATED_SOURCE
            events[0].source shouldBe RelayEventService.TOR_METRICS_SOURCE
            // Entries without links point to the timeline
            events[0].links shouldBe listOf(RelayEventService.TOR_METRICS_SOURCE.url)
            events[2].links shouldBe listOf("https://blog.torproject.org/tor-network-ator-relays/")
        }

        "keeps the last valid copies when a download fails or is invalid" {
            responses["/events.json"] = 200 to curated("first")
            responses["/news.atom"] = 200 to feed
            val service = service()
            service.refresh()
            val before = service.getEvents().map { it.id }

            responses["/events.json"] = 200 to """{"events": [{"id": "broken"}]}""".toByteArray()
            responses["/news.atom"] = 200 to "<feed xmlns=\"http://www.w3.org/2005/Atom\"></feed>".toByteArray()
            service.refresh()
            service.getEvents().map { it.id } shouldBe before

            responses["/events.json"] = 500 to ByteArray(0)
            responses["/news.atom"] = 302 to ByteArray(0)
            service.refresh()
            service.getEvents().map { it.id } shouldBe before
        }

        "refuses a feed larger than the limit" {
            responses["/events.json"] = 200 to curated("only")
            responses["/news.atom"] = 200 to feed
            val service = service(maxFeedBytes = 100)
            service.refresh()
            service.getEvents().map { it.id } shouldBe listOf("only")
        }

        "gives up on a feed whose body stops arriving" {
            responses["/events.json"] = 200 to curated("only")
            val service = service(feedPath = "/stalled", requestTimeout = Duration.ofSeconds(1))
            val start = System.nanoTime()
            service.refresh()
            Duration.ofNanos(System.nanoTime() - start).toMillis() shouldBeLessThan 10_000
            service.getEvents().map { it.id } shouldBe listOf("only")
        }
    })
