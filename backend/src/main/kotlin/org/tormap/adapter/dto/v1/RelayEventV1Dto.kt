@file:Suppress("unused")

package org.tormap.adapter.dto.v1

import java.time.LocalDate

/**
 * An event that may explain unusual days in the number of relays, in the public API v1.
 * Field names and types are part of the API contract (see api/openapi-v1.json).
 *
 * @param id unique within its source; the curated list's ID, or the Atom entry ID of a Tor Metrics timeline entry
 * @param to the last day, null while the event lasts
 * @param countries ISO 3166 alpha-2 codes of the affected countries, empty for the whole network
 * @param links https links to sources that describe the event
 */
class RelayEventV1Dto(
    val id: String,
    val title: String,
    val from: LocalDate,
    val to: LocalDate?,
    val countries: List<String>,
    val links: List<String>,
    val source: RelayEventSourceV1Dto,
)

/**
 * Where an event comes from. Shown with the event, as attribution.
 *
 * @param license null if the source needs no attribution
 */
class RelayEventSourceV1Dto(val name: String, val url: String, val license: String?, val licenseUrl: String?)
