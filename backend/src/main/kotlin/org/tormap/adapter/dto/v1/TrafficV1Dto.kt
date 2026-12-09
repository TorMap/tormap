@file:Suppress("unused")

package org.tormap.adapter.dto.v1

import java.time.LocalDate

/**
 * The bytes a relay read and wrote on a day (UTC), from the `read-history` and `write-history` of its extra-info
 * descriptors, in the public API v1. Relays report 24 hour intervals (15 minutes in old Tor versions) that end at a time
 * of their own; an interval counts for the day of its middle. Field names and types are part of the API contract (see
 * api/openapi-v1.json).
 */
class RelayTrafficV1Dto(val fingerprint: String, val readBytes: Long, val writtenBytes: Long)

/** The bytes a relay read and wrote on [day] (UTC), see [RelayTrafficV1Dto] */
class DailyTrafficV1Dto(val day: LocalDate, val readBytes: Long, val writtenBytes: Long)

/**
 * The `bandwidth-weights` of the first consensus of a day, which Tor clients use together with the consensus weights
 * to pick guard, middle and exit relays (see section 3.8.3 of dir-spec). The keys are like `Wgg` or `Wmd`, the values
 * are fractions of [scale].
 */
class BandwidthWeightsV1Dto(val day: LocalDate, val scale: Int, val weights: Map<String, Int>)
