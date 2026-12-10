package org.tormap.adapter.controller

import io.swagger.v3.oas.annotations.Operation
import io.swagger.v3.oas.annotations.tags.Tag
import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import org.springframework.web.server.ResponseStatusException
import org.tormap.adapter.dto.v1.TimelineFramesV1Dto
import org.tormap.adapter.dto.v1.TimelineMonthV1Dto
import org.tormap.service.TimelineFramesService
import org.tormap.service.TimelineService
import org.tormap.util.CanonicalDates

/**
 * Part of the public API v1 (see [ApiV1Controller]): the relays of a month in a compact form, so the map can play
 * through history at many days per second.
 */
@RestController
@RequestMapping(ApiV1Controller.PATH)
@Tag(name = "API v1", description = "Stable public API, used by the TorMap CLI")
class TimelineV1Controller(
    private val timelineService: TimelineService,
    private val timelineFramesService: TimelineFramesService,
    private val relayLocationController: RelayLocationController,
) {
    @Operation(
        summary = "Returns where relays were on each day of a month (like 2024-05), as compact parallel arrays " +
            "of location, type and the days each relay was online.",
    )
    @GetMapping("timeline/{month}")
    fun getTimelineMonth(@PathVariable month: String): TimelineMonthV1Dto {
        // The month is the cache key, so only its canonical form is accepted
        val yearMonth = CanonicalDates.parseMonth(month)
            ?: throw ResponseStatusException(HttpStatus.BAD_REQUEST, "The month must be like 2024-05.")
        return timelineService.getMonth(yearMonth)
    }

    @Operation(
        summary = "Returns the frames of the timeline video for a step and period: days of a month (day/2024-05), " +
            "weeks of a quarter (week/2024-Q2) or months of a year (month/2024). Each entry is a rounded location " +
            "and relay type with the frames in which it was online.",
    )
    @GetMapping("timeline/{step}/{period}")
    fun getTimelineFrames(@PathVariable step: String, @PathVariable period: String): TimelineFramesV1Dto {
        val parsed = TimelineFramesService.Period.parse(step, period) ?: throw ResponseStatusException(
            HttpStatus.BAD_REQUEST,
            "Use day/2024-05, week/2024-Q2 or month/2024.",
        )
        return timelineFramesService.getFrames(parsed, relayLocationController.getDays())
    }
}
