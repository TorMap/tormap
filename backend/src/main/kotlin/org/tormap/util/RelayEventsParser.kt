package org.tormap.util

import tools.jackson.core.JacksonException
import tools.jackson.core.StreamReadFeature
import tools.jackson.databind.DeserializationFeature
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.net.URI
import java.time.LocalDate
import java.time.format.DateTimeParseException
import java.util.Locale

/** An event that explains unusual days in the number of relays */
data class RelayEvent(
    val id: String,
    val title: String,
    val from: LocalDate,
    /** The last day, null while the event lasts */
    val to: LocalDate?,
    /** ISO 3166 alpha-2 codes, empty for the whole network */
    val countries: List<String>,
    val links: List<String>,
)

/** The curated list of events (`data/events.json`) */
data class CuratedRelayEvents(
    val events: List<RelayEvent>,
    /** Atom entry IDs of Tor Metrics timeline entries not to show */
    val hiddenTorMetricsEntries: Set<String>,
)

class InvalidRelayEventsException(message: String) : RuntimeException(message)

/**
 * Parses and validates the curated list of relay events (`data/events.json`). The list is loaded from the repository at
 * runtime, so it is checked strictly: any unknown field, missing field or invalid value rejects the whole list, and
 * the caller keeps the last valid one. The backend tests run the same check on the file in the repository.
 */
object RelayEventsParser {
    const val MAX_BYTES = 1_048_576
    const val MAX_EVENTS = 5_000
    const val MAX_TITLE_LENGTH = 120
    const val MAX_LINKS = 5
    const val MAX_LINK_LENGTH = 500
    const val MAX_HIDDEN_ENTRIES = 5_000
    private const val MAX_ID_LENGTH = 80
    private const val MAX_COUNTRIES = 50

    private val idPattern = Regex("^[a-z0-9]+(-[a-z0-9]+)*$")
    private val datePattern = Regex("^\\d{4}-\\d{2}-\\d{2}$")
    val isoCountries: Set<String> = Locale.getISOCountries().toSet()
    private val firstDay = LocalDate.of(2000, 1, 1)

    private val mapper = JsonMapper.builder()
        .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
        .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
        .build()

    /**
     * @throws InvalidRelayEventsException with the first problem found
     */
    fun parse(json: ByteArray): CuratedRelayEvents {
        if (json.size > MAX_BYTES) fail("The list is larger than $MAX_BYTES bytes")
        val root = try {
            mapper.readTree(json)
        } catch (exception: JacksonException) {
            fail("Not valid JSON: ${exception.originalMessage.take(200)}")
        }
        if (root == null || !root.isObject) fail("The list must be a JSON object")
        checkFields(root, "the list", setOf("events", "hiddenTorMetricsEntries"), required = setOf("events"))

        val eventNodes = root.get("events")
        if (!eventNodes.isArray) fail("'events' must be an array")
        if (eventNodes.size() > MAX_EVENTS) fail("More than $MAX_EVENTS events")
        val events = eventNodes.mapIndexed { index, node -> parseEvent(node, index) }
        events.groupBy { it.id }.filterValues { it.size > 1 }.keys.firstOrNull()?.let { fail("Duplicate id '$it'") }

        val hiddenNode = root.get("hiddenTorMetricsEntries")
        val hidden = when {
            hiddenNode == null -> emptySet()

            !hiddenNode.isArray -> fail("'hiddenTorMetricsEntries' must be an array")

            hiddenNode.size() > MAX_HIDDEN_ENTRIES -> fail("More than $MAX_HIDDEN_ENTRIES hidden entries")

            else -> hiddenNode.mapIndexed { index, node ->
                val value = text(node, "hiddenTorMetricsEntries[$index]")
                if (!value.startsWith("https://metrics.torproject.org/news.atom#") || value.length > MAX_LINK_LENGTH) {
                    fail("hiddenTorMetricsEntries[$index] must be an entry ID of the Tor Metrics Atom feed")
                }
                value
            }.toSet()
        }
        return CuratedRelayEvents(events, hidden)
    }

    private fun parseEvent(node: JsonNode, index: Int): RelayEvent {
        val where = "events[$index]"
        if (!node.isObject) fail("$where must be an object")
        checkFields(node, where, setOf("id", "title", "from", "to", "countries", "links"))

        val id = text(node.get("id"), "$where.id")
        if (id.length > MAX_ID_LENGTH || !idPattern.matches(id)) {
            fail("$where.id must be lowercase letters, digits and single '-', at most $MAX_ID_LENGTH characters")
        }
        val title = text(node.get("title"), "$where.title").trim()
        if (title.isEmpty() ||
            title.length > MAX_TITLE_LENGTH
        ) {
            fail("$where.title must have 1 to $MAX_TITLE_LENGTH characters")
        }
        if (title.any { it.isISOControl() }) fail("$where.title must not contain control characters")

        val from = date(node.get("from"), "$where.from")
        val toNode = node.get("to")
        val to = if (toNode.isNull) null else date(toNode, "$where.to")
        if (to != null && to < from) fail("$where.to must not be before 'from'")

        val countriesNode = node.get("countries")
        if (!countriesNode.isArray || countriesNode.size() > MAX_COUNTRIES) {
            fail("$where.countries must be an array of at most $MAX_COUNTRIES country codes")
        }
        val countries = countriesNode.mapIndexed { countryIndex, countryNode ->
            val country = text(countryNode, "$where.countries[$countryIndex]")
            if (country !in isoCountries) fail("$where.countries[$countryIndex] must be an ISO 3166 code like 'CN'")
            country
        }
        if (countries.toSet().size != countries.size) fail("$where.countries has duplicates")

        val linksNode = node.get("links")
        if (!linksNode.isArray || linksNode.isEmpty || linksNode.size() > MAX_LINKS) {
            fail("$where.links must be an array of 1 to $MAX_LINKS links")
        }
        val links = linksNode.mapIndexed { linkIndex, linkNode ->
            val link = text(linkNode, "$where.links[$linkIndex]")
            if (!isHttpsLink(
                    link,
                )
            ) {
                fail("$where.links[$linkIndex] must be an https:// link of at most $MAX_LINK_LENGTH characters")
            }
            link
        }
        return RelayEvent(id, title, from, to, countries, links)
    }

    /** Whether the link can be shown to visitors as is: https, a host, no credentials, no whitespace */
    fun isHttpsLink(link: String): Boolean {
        if (link.length > MAX_LINK_LENGTH || link.any { it.isWhitespace() || it.isISOControl() }) return false
        val uri = try {
            URI(link)
        } catch (_: Exception) {
            return false
        }
        return uri.scheme == "https" && !uri.host.isNullOrBlank() && uri.rawUserInfo == null
    }

    private fun checkFields(node: JsonNode, where: String, allowed: Set<String>, required: Set<String> = allowed) {
        val names = node.propertyNames().toSet()
        (names - allowed).firstOrNull()?.let { fail("$where has the unknown field '$it'") }
        (required - names).firstOrNull()?.let { fail("$where is missing '$it'") }
    }

    private fun text(node: JsonNode, where: String): String {
        if (!node.isString) fail("$where must be a string")
        return node.stringValue()
    }

    private fun date(node: JsonNode, where: String): LocalDate {
        val value = text(node, where)
        val date = try {
            if (datePattern.matches(value)) LocalDate.parse(value) else null
        } catch (_: DateTimeParseException) {
            null
        }
        if (date == null || date < firstDay) fail("$where must be a date like 2014-12-26")
        return date
    }

    private fun fail(message: String): Nothing = throw InvalidRelayEventsException(message)
}
