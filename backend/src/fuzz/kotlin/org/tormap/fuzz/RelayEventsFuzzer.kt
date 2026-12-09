package org.tormap.fuzz

import com.code_intelligence.jazzer.api.FuzzedDataProvider
import org.tormap.util.InvalidRelayEventsException
import org.tormap.util.RelayEventsParser

/**
 * The curated list of relay events is loaded from the repository at runtime. An invalid list must be rejected with
 * [InvalidRelayEventsException], never with another exception or by accepting invalid values.
 */
object RelayEventsFuzzer {
    @JvmStatic
    fun fuzzerTestOneInput(data: FuzzedDataProvider) {
        val events = try {
            RelayEventsParser.parse(data.consumeRemainingAsBytes())
        } catch (_: InvalidRelayEventsException) {
            return
        }
        events.events.forEach { event ->
            check(event.links.all(RelayEventsParser::isHttpsLink)) { "Accepted an invalid link" }
            check(event.to?.let { it >= event.from } ?: true) { "Accepted an event that ends before it starts" }
            check(event.countries.all { it in RelayEventsParser.isoCountries }) { "Accepted an invalid country" }
        }
    }
}
