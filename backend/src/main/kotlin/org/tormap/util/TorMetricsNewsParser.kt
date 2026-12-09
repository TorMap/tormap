package org.tormap.util

import org.w3c.dom.Element
import org.w3c.dom.Node
import org.xml.sax.InputSource
import java.io.InputStream
import java.time.LocalDate
import java.util.Locale
import javax.xml.XMLConstants
import javax.xml.parsers.DocumentBuilderFactory

/** An entry of the Tor Metrics timeline (https://metrics.torproject.org/news.html) */
data class TorMetricsNewsEntry(
    /** The Atom entry ID, like `https://metrics.torproject.org/news.atom#2023-11-16Removal12` */
    val id: String,
    val title: String,
    val from: LocalDate,
    /** The last day, null if the entry says "to present" */
    val to: LocalDate?,
    /** Like `relay`, `OR`, `bridge`, `snowflake` */
    val protocols: Set<String>,
    /** ISO 3166 alpha-2 codes of the places the entry names */
    val countries: List<String>,
    val links: List<String>,
)

/**
 * Parses the Atom feed of the Tor Metrics timeline (https://metrics.torproject.org/news.atom). The feed is untrusted
 * content: DTDs and external entities are refused, every field is validated, and invalid entries are skipped.
 *
 * Each entry's content is an XHTML `<dl>` with the `Dates` ("2023-11-16", "2012-05-15 to 2012-12-15" or
 * "2021-12-22 to present"), `Protocols` and `Places` (country names, one per line), followed by a list of links.
 */
object TorMetricsNewsParser {
    private const val ATOM = "http://www.w3.org/2005/Atom"
    private const val XHTML = "http://www.w3.org/1999/xhtml"
    const val ENTRY_ID_PREFIX = "https://metrics.torproject.org/news.atom#"
    private const val MAX_ID_LENGTH = 200
    private const val MAX_TITLE_LENGTH = 300
    private const val MAX_ENTRIES = 10_000
    private val datesPattern = Regex("^(\\d{4}-\\d{2}-\\d{2})(?: to (\\d{4}-\\d{2}-\\d{2}|present))?$")
    private val protocolPattern = Regex("^[A-Za-z0-9-]{1,30}$")

    /** Names the feed uses that differ from Java's English country names */
    private val countryAliases = mapOf(
        "congo, the democratic republic of the" to "CD",
        "hong kong" to "HK",
        "korea, republic of" to "KR",
        "korea, democratic people's republic of" to "KP",
        "macau" to "MO",
        "macao" to "MO",
        "myanmar" to "MM",
        "tanzania, united republic of" to "TZ",
        "turkey" to "TR",
        "iran, islamic republic of" to "IR",
        "russian federation" to "RU",
        "syrian arab republic" to "SY",
        "viet nam" to "VN",
        "moldova, republic of" to "MD",
        "venezuela, bolivarian republic of" to "VE",
        "bolivia, plurinational state of" to "BO",
        "lao people's democratic republic" to "LA",
        "taiwan, province of china" to "TW",
    )
    private val countryByName: Map<String, String> = Locale.getISOCountries().associateBy { code ->
        Locale.Builder().setRegion(code).build().getDisplayCountry(Locale.ENGLISH).lowercase(Locale.ROOT)
    } + countryAliases

    /**
     * @param onInvalidEntry called for every entry that is skipped
     * @throws Exception if the document is not an Atom feed at all
     */
    fun parse(input: InputStream, onInvalidEntry: () -> Unit = {}): List<TorMetricsNewsEntry> {
        val document = documentBuilderFactory().newDocumentBuilder().apply {
            // Never resolve anything from outside the document
            setEntityResolver { _, _ -> throw IllegalArgumentException("External entities are not allowed") }
            setErrorHandler(null)
        }.parse(InputSource(input))
        val feed = document.documentElement
        require(feed.namespaceURI == ATOM && feed.localName == "feed") { "Not an Atom feed" }
        val entries = feed.childElements(ATOM, "entry")
        require(entries.size <= MAX_ENTRIES) { "More than $MAX_ENTRIES entries" }
        return entries.mapNotNull { entry ->
            val parsed = try {
                parseEntry(entry)
            } catch (_: RuntimeException) {
                null
            }
            if (parsed == null) onInvalidEntry()
            parsed
        }
    }

    private fun documentBuilderFactory() = DocumentBuilderFactory.newInstance().apply {
        isNamespaceAware = true
        isXIncludeAware = false
        isExpandEntityReferences = false
        setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true)
        setFeature("http://apache.org/xml/features/disallow-doctype-decl", true)
        setFeature("http://xml.org/sax/features/external-general-entities", false)
        setFeature("http://xml.org/sax/features/external-parameter-entities", false)
        setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "")
        setAttribute(XMLConstants.ACCESS_EXTERNAL_SCHEMA, "")
    }

    private fun parseEntry(entry: Element): TorMetricsNewsEntry? {
        val id = entry.childElements(ATOM, "id").singleOrNull()?.textContent?.trim() ?: return null
        if (!id.startsWith(ENTRY_ID_PREFIX) || id.length > MAX_ID_LENGTH || id.any { it.isWhitespace() }) return null
        val title = entry.childElements(ATOM, "title").singleOrNull()?.textContent.normalizeSpace()
        if (title.isEmpty() || title.length > MAX_TITLE_LENGTH) return null

        val content = entry.childElements(ATOM, "content").singleOrNull() ?: return null
        val definitions = definitions(content.descendants(XHTML, "dl").firstOrNull() ?: return null)
        // The dates may be split over lines, like "2017-08-27 to" and "2017-08-29"
        val dates = datesPattern.matchEntire(definitions["Dates"]?.joinToString(" ") ?: return null) ?: return null
        val from = LocalDate.parse(dates.groupValues[1])
        val toValue = dates.groupValues[2]
        val to = when (toValue) {
            "present" -> null
            "" -> from
            else -> LocalDate.parse(toValue).also { if (it < from) return null }
        }
        val protocols = definitions["Protocols"].orEmpty().filter { protocolPattern.matches(it) }.toSet()
        val countries = definitions["Places"].orEmpty()
            .mapNotNull { countryByName[it.lowercase(Locale.ROOT)] }
            .distinct()
        val links = content.descendants(XHTML, "a")
            .map { it.getAttribute("href").trim() }
            .filter { RelayEventsParser.isHttpsLink(it) }
            .distinct()
            .take(RelayEventsParser.MAX_LINKS)
        return TorMetricsNewsEntry(id, title, from, to, protocols, countries, links)
    }

    /** The lines of each `<dd>` by the text of the `<dt>` before it */
    private fun definitions(list: Element): Map<String, List<String>> {
        val result = mutableMapOf<String, List<String>>()
        var term: String? = null
        list.childElements(XHTML).forEach { element ->
            when (element.localName) {
                "dt" -> term = element.textContent.normalizeSpace()

                "dd" -> term?.let { key ->
                    result[key] = element.textContent.lines().map { it.normalizeSpace() }.filter { it.isNotEmpty() }
                }
            }
        }
        return result
    }

    private fun String?.normalizeSpace() = this.orEmpty().trim().replace(Regex("\\s+"), " ")

    private fun Element.childElements(namespace: String, localName: String? = null): List<Element> {
        val result = mutableListOf<Element>()
        var child = firstChild
        while (child != null) {
            if (child.nodeType == Node.ELEMENT_NODE && child.namespaceURI == namespace &&
                (localName == null || child.localName == localName)
            ) {
                result.add(child as Element)
            }
            child = child.nextSibling
        }
        return result
    }

    private fun Element.descendants(namespace: String, localName: String): List<Element> {
        val nodes = getElementsByTagNameNS(namespace, localName)
        return (0 until nodes.length).map { nodes.item(it) as Element }
    }
}
