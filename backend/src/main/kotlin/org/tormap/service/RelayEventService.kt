package org.tormap.service

import org.springframework.core.io.ClassPathResource
import org.springframework.stereotype.Service
import org.tormap.adapter.dto.v1.RelayEventSourceV1Dto
import org.tormap.adapter.dto.v1.RelayEventV1Dto
import org.tormap.config.value.RelayEventsConfig
import org.tormap.util.CuratedRelayEvents
import org.tormap.util.DeadlineInputStream
import org.tormap.util.LimitedInputStream
import org.tormap.util.RelayEventsParser
import org.tormap.util.TorMetricsNewsEntry
import org.tormap.util.TorMetricsNewsParser
import org.tormap.util.logger
import java.io.InputStream
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.util.concurrent.atomic.AtomicInteger

/**
 * Serves the events that explain unusual days in the number of relays: the curated list of the repository
 * (`data/events.json`) and the relay related entries of the Tor Metrics timeline.
 *
 * Both are downloaded once a day, so changes show up without a new release. A download that fails or does not pass
 * validation keeps the last good copy. Until the first download, the curated list comes from the copy in the image.
 */
@Service
class RelayEventService(private val config: RelayEventsConfig) {
    private val logger = logger()
    private val httpClient: HttpClient = HttpClient.newBuilder()
        .connectTimeout(config.connectTimeout)
        // The hosts are configured and trusted, a redirect to another host is not
        .followRedirects(HttpClient.Redirect.NEVER)
        .build()

    @Volatile
    private var curated: CuratedRelayEvents = loadBundledCuratedEvents()

    @Volatile
    private var torMetricsEntries: List<TorMetricsNewsEntry> = emptyList()

    @Volatile
    private var events: List<RelayEventV1Dto> = merge()

    /** All events, oldest first */
    fun getEvents(): List<RelayEventV1Dto> = events

    /**
     * Downloads the curated list and the Tor Metrics timeline. Failures are logged and retried by the next run.
     */
    fun refresh() {
        refreshCurated()
        refreshTorMetrics()
        events = merge()
    }

    private fun refreshCurated() {
        val url = config.curatedUrl.ifBlank { return }
        try {
            curated =
                RelayEventsParser.parse(
                    download(url, RelayEventsParser.MAX_BYTES.toLong(), "application/json").use {
                        it.readBytes()
                    },
                )
            logger.info("Loaded {} curated relay events", curated.events.size)
        } catch (exception: Exception) {
            logger.warn("Could not load the curated relay events, keeping the last valid list! {}", exception.message)
        }
    }

    private fun refreshTorMetrics() {
        val url = config.torMetricsFeedUrl.ifBlank { return }
        try {
            val invalidEntries = AtomicInteger()
            val entries = download(url, config.maxFeedBytes, "application/atom+xml").use { body ->
                TorMetricsNewsParser.parse(body) { invalidEntries.incrementAndGet() }
            }
            // An empty feed is more likely broken than a timeline without any entry
            check(entries.isNotEmpty()) { "The feed has no valid entries" }
            invalidEntries.get().takeIf { it > 0 }?.let {
                logger.warn("Skipped {} invalid entries of the Tor Metrics timeline", it)
            }
            torMetricsEntries = entries
            logger.info("Loaded {} Tor Metrics timeline entries", entries.size)
        } catch (exception: Exception) {
            logger.warn("Could not load the Tor Metrics timeline, keeping the last valid copy! {}", exception.message)
        }
    }

    private fun download(url: String, maxBytes: Long, accept: String): InputStream {
        val uri = URI.create(url)
        require(uri.scheme == "http" || uri.scheme == "https") { "Only http(s) is supported" }
        require(!uri.host.isNullOrBlank()) { "The url has no host" }
        val request = HttpRequest.newBuilder(uri)
            .timeout(config.requestTimeout)
            .header("Accept", accept)
            .GET()
            .build()
        val response = httpClient.send(request, HttpResponse.BodyHandlers.ofInputStream())
        if (response.statusCode() != 200) {
            response.body().close()
            error("Unexpected status ${response.statusCode()}")
        }
        // The request timeout only covers the response headers, so reading the body gets its own deadline
        return LimitedInputStream(DeadlineInputStream(response.body(), config.requestTimeout), maxBytes)
    }

    private fun merge(): List<RelayEventV1Dto> {
        val current = curated
        val curatedEvents = current.events.map {
            RelayEventV1Dto(it.id, it.title, it.from, it.to, it.countries, it.links, CURATED_SOURCE)
        }
        val torMetricsEvents = torMetricsEntries
            .filter { entry -> entry.id !in current.hiddenTorMetricsEntries }
            .filter { entry -> entry.protocols.any { it in config.torMetricsProtocols } }
            .map {
                RelayEventV1Dto(
                    id = it.id,
                    title = it.title,
                    from = it.from,
                    to = it.to,
                    countries = it.countries,
                    links = it.links.ifEmpty { listOf(TOR_METRICS_SOURCE.url) },
                    source = TOR_METRICS_SOURCE,
                )
            }
        return (curatedEvents + torMetricsEvents).sortedWith(compareBy({ it.from }, { it.to }, { it.id }))
    }

    private fun loadBundledCuratedEvents(): CuratedRelayEvents = try {
        ClassPathResource(BUNDLED_EVENTS).inputStream.use {
            RelayEventsParser.parse(it.readNBytes(RelayEventsParser.MAX_BYTES + 1))
        }
    } catch (exception: Exception) {
        // The build checks the file, so this only happens with a broken build
        logger.error("Could not load the bundled relay events! {}", exception.message)
        CuratedRelayEvents(emptyList(), emptySet())
    }

    companion object {
        const val BUNDLED_EVENTS = "events/events.json"

        val CURATED_SOURCE = RelayEventSourceV1Dto(
            name = "TorMap",
            url = "https://github.com/TorMap/tormap/blob/master/data/events.json",
            license = null,
            licenseUrl = null,
        )

        val TOR_METRICS_SOURCE = RelayEventSourceV1Dto(
            name = "Tor Metrics timeline",
            url = "https://metrics.torproject.org/news.html",
            license = "CC BY 3.0 US",
            licenseUrl = "https://creativecommons.org/licenses/by/3.0/us/",
        )
    }
}
