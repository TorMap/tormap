package org.tormap.config.value

import org.springframework.boot.context.properties.ConfigurationProperties
import java.time.Duration

/**
 * Where the events shown on the date slider come from (see `data/README.md`): the curated list in the repository and
 * the Tor Metrics timeline. Both are downloaded once a day; the copy of the curated list in the image is the fallback.
 */
@ConfigurationProperties("relay-events")
data class RelayEventsConfig(
    /** The curated list on the default branch, http(s) only. Empty to only use the copy in the image. */
    val curatedUrl: String,

    /** The Atom feed of the Tor Metrics timeline, http(s) only. Empty to not show Tor Metrics entries. */
    val torMetricsFeedUrl: String,

    /** Tor Metrics entries are shown if they name one of these protocols (the feed's spelling, like `relay`) */
    val torMetricsProtocols: Set<String>,

    /** The maximum number of bytes read from the Tor Metrics feed. It is about 1 MB. */
    val maxFeedBytes: Long,

    val connectTimeout: Duration,

    /** The time until the response headers arrive, and again the time reading the body may take */
    val requestTimeout: Duration,
)
