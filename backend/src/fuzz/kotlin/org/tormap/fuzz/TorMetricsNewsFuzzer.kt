package org.tormap.fuzz

import com.code_intelligence.jazzer.api.FuzzedDataProvider
import org.tormap.util.RelayEventsParser
import org.tormap.util.TorMetricsNewsParser
import org.xml.sax.SAXException

/**
 * The Atom feed of the Tor Metrics timeline is untrusted content. A broken document may be refused, but invalid entries
 * must be skipped, and nothing it contains may be resolved from outside the document.
 */
object TorMetricsNewsFuzzer {
    @JvmStatic
    fun fuzzerTestOneInput(data: FuzzedDataProvider) {
        val entries = try {
            TorMetricsNewsParser.parse(data.consumeRemainingAsBytes().inputStream())
        } catch (_: SAXException) {
            return
        } catch (_: IllegalArgumentException) {
            // Not an Atom feed, or one with too many entries
            return
        }
        entries.forEach { entry ->
            check(entry.id.startsWith(TorMetricsNewsParser.ENTRY_ID_PREFIX)) { "Accepted an invalid ID" }
            check(entry.links.all(RelayEventsParser::isHttpsLink)) { "Accepted an invalid link" }
            check(entry.to?.let { it >= entry.from } ?: true) { "Accepted an entry that ends before it starts" }
        }
    }
}
