package org.tormap.adapter.dto.v1

import io.swagger.v3.oas.annotations.media.ArraySchema
import io.swagger.v3.oas.annotations.media.Schema

/**
 * The frames of the timeline video for a step size and period, see `GET /v1/timeline/{step}/{period}`. Entries are
 * locations, not relays: relays at the same rounded location with the same type are merged, because the map draws
 * them as one dot. Index i of every entry array describes the same location and type. Field names and types are part
 * of the API contract (see api/openapi-v1.json): only add fields, never rename or remove them.
 */
@Schema(description = "Frames of the timeline video, with the locations and types of relays online in each frame.")
class TimelineFramesV1Dto(
    @field:Schema(description = "The step between frames: day, week or month.")
    val step: String,
    @field:Schema(
        description = "The period: a month like 2024-05 (day), a quarter like 2024-Q2 (week) or a year like " +
            "2024 (month).",
    )
    val period: String,
    @field:ArraySchema(arraySchema = Schema(description = "The day of each frame, oldest first. At most 31 frames."))
    val frames: List<String>,
    @field:ArraySchema(arraySchema = Schema(description = "Latitude of each entry, rounded to 2 decimals."))
    val latitudes: DoubleArray,
    @field:ArraySchema(arraySchema = Schema(description = "Longitude of each entry, rounded to 2 decimals."))
    val longitudes: DoubleArray,
    @field:ArraySchema(arraySchema = Schema(description = "Type of each entry: 0 other, 1 guard, 2 exit."))
    val types: IntArray,
    @field:ArraySchema(
        arraySchema = Schema(
            description = "Frames in which at least one relay of the entry was online, as bits: bit 0 (value 1) is " +
                "the first frame.",
        ),
    )
    val online: IntArray,
)
