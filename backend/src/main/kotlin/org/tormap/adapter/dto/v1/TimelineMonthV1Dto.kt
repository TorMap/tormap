package org.tormap.adapter.dto.v1

import io.swagger.v3.oas.annotations.media.ArraySchema
import io.swagger.v3.oas.annotations.media.Schema

/**
 * Where relays were on each day of a month, compact enough to play the map like a video. Entries are stored as
 * parallel arrays: index i of every array describes the same relay. A relay that moved or changed its type within the
 * month has one entry per location and type. Field names and types are part of the API contract (see
 * api/openapi-v1.json): only add fields, never rename or remove them.
 */
@Schema(description = "The relays of a month as parallel arrays, one entry per relay, location and type.")
class TimelineMonthV1Dto(
    @field:Schema(description = "The month, like 2024-05.")
    val month: String,
    @field:ArraySchema(arraySchema = Schema(description = "Latitude of each entry, rounded to 2 decimals."))
    val latitudes: DoubleArray,
    @field:ArraySchema(arraySchema = Schema(description = "Longitude of each entry, rounded to 2 decimals."))
    val longitudes: DoubleArray,
    @field:ArraySchema(arraySchema = Schema(description = "Type of each entry: 0 other, 1 guard, 2 exit."))
    val types: IntArray,
    @field:ArraySchema(
        arraySchema = Schema(
            description = "Days of the month each entry was in a consensus, as bits: bit 0 (value 1) is the 1st " +
                "day, bit 30 the 31st.",
        ),
    )
    val days: IntArray,
) {
    companion object {
        const val TYPE_OTHER = 0
        const val TYPE_GUARD = 1
        const val TYPE_EXIT = 2
    }
}
