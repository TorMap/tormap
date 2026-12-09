package org.tormap.adapter.controller

import io.swagger.v3.oas.annotations.Operation
import io.swagger.v3.oas.annotations.tags.Tag
import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import org.springframework.web.server.ResponseStatusException
import org.tormap.adapter.dto.v1.TimelineMonthV1Dto
import org.tormap.service.TimelineService
import java.time.YearMonth
import java.time.format.DateTimeParseException

/**
 * Part of the public API v1 (see [ApiV1Controller]): the relays of a month in a compact form, so the map can play
 * through history at many days per second.
 */
@RestController
@RequestMapping(ApiV1Controller.PATH)
@Tag(name = "API v1", description = "Stable public API, used by the TorMap CLI")
class TimelineV1Controller(private val timelineService: TimelineService) {
    @Operation(
        summary = "Returns where relays were on each day of a month (like 2024-05), as compact parallel arrays " +
            "of location, type and the days each relay was online.",
    )
    @GetMapping("timeline/{month}")
    fun getTimelineMonth(@PathVariable month: String): TimelineMonthV1Dto {
        // Padded years like +0002024 would parse to the same month but create more cache keys
        val yearMonth = try {
            YearMonth.parse(month)
        } catch (_: DateTimeParseException) {
            null
        }
        if (yearMonth == null || yearMonth.toString() != month) {
            throw ResponseStatusException(HttpStatus.BAD_REQUEST, "The month must be like 2024-05.")
        }
        return timelineService.getMonth(yearMonth)
    }
}
