@file:Suppress("unused")

package org.tormap.adapter.dto.v1

import java.time.LocalDate

/**
 * A page of the relays that match a search across all months, in the public API v1. Field names and types are part
 * of the API contract (see api/openapi-v1.json).
 *
 * @param relays the matching relays, the most recently seen first
 * @param offset the number of relays skipped before this page
 * @param limit the most relays a page has
 * @param hasMore whether there are more matching relays after this page
 */
class RelaySearchV1Dto(val relays: List<RelaySearchResultV1Dto>, val offset: Int, val limit: Int, val hasMore: Boolean)

/**
 * A relay that matches a search. The months are those in which the relay's server descriptor matched the search,
 * e.g. had the searched address, and the other fields are from the latest of these months.
 *
 * @param months the months in which the relay matched, oldest first
 * @param day the day of the relay's latest server descriptor in the last of these months
 */
class RelaySearchResultV1Dto(
    val fingerprint: String,
    val nickname: String,
    val address: String,
    val autonomousSystemNumber: Int?,
    val autonomousSystemName: String?,
    val firstMonth: String,
    val lastMonth: String,
    val day: LocalDate,
    val months: List<String>,
)
