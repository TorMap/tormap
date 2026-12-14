package org.tormap.service

import org.springframework.cache.annotation.Cacheable
import org.springframework.stereotype.Service
import org.tormap.adapter.dto.v1.TimelineFramesV1Dto
import org.tormap.config.CacheConfig
import org.tormap.database.repository.RelayLocationRepositoryImpl
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.YearMonth
import java.time.temporal.TemporalAdjusters

/**
 * Frames of the timeline video: for each step size only the days it shows, merged per location, so playing weeks or
 * months per second downloads a small part of the data of whole months.
 */
@Service
class TimelineFramesService(
    private val relayLocationRepositoryImpl: RelayLocationRepositoryImpl,
    private val timelineLoadLimiter: TimelineLoadLimiter,
) {
    enum class Step(val label: String) { DAY("day"), WEEK("week"), MONTH("month") }

    /**
     * A period of frames: a month for days, a quarter for weeks and a year for months, so each has at most 31 frames
     */
    data class Period(val step: Step, val start: LocalDate, val endExclusive: LocalDate, val label: String) {
        companion object {
            private val QUARTER = Regex("^(\\d{4})-Q([1-4])$")
            private val YEAR = Regex("^\\d{4}$")
            private val MONTH = Regex("^\\d{4}-(0[1-9]|1[0-2])$")

            /** The period of a step, or null if it is malformed. Only the canonical form is accepted. */
            fun parse(step: String, period: String): Period? {
                val parsedStep = Step.entries.find { it.label == step } ?: return null
                return when (parsedStep) {
                    Step.DAY -> MONTH.matchEntire(period)?.let {
                        val month = YearMonth.parse(period)
                        Period(parsedStep, month.atDay(1), month.plusMonths(1).atDay(1), period)
                    }

                    Step.WEEK -> QUARTER.matchEntire(period)?.let {
                        val start = YearMonth.of(it.groupValues[1].toInt(), (it.groupValues[2].toInt() - 1) * 3 + 1)
                        Period(parsedStep, start.atDay(1), start.plusMonths(3).atDay(1), period)
                    }

                    Step.MONTH -> YEAR.matchEntire(period)?.let {
                        val start = LocalDate.of(period.toInt(), 1, 1)
                        Period(parsedStep, start, start.plusYears(1), period)
                    }
                }?.takeIf { it.start.year in 1000..9999 }
            }

            /** The periods of all steps that contain the month, to evict them when it is reprocessed */
            fun containing(month: YearMonth): List<String> = listOf(
                "day/$month",
                "week/${month.year}-Q${(month.monthValue - 1) / 3 + 1}",
                "month/${month.year}",
            )
        }

        val cacheKey get() = "${step.label}/$label"

        /**
         * The day of each frame: every available day for days, the first available day of each week (starting on
         * Monday) for weeks, and the first available day of each month for months.
         */
        fun frameDays(availableDays: Collection<LocalDate>): List<LocalDate> {
            val days = availableDays.filter { it >= start && it < endExclusive }.sorted()
            return when (step) {
                Step.DAY -> days
                Step.WEEK -> days.distinctBy { it.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)) }
                Step.MONTH -> days.distinctBy { YearMonth.from(it) }
            }
        }
    }

    // Periods without relays are not cached, so requests for made-up periods can not evict real ones
    @Cacheable(CacheConfig.API_V1_TIMELINE_FRAMES, key = "#period.cacheKey", unless = "#result.frames.isEmpty()")
    fun getFrames(period: Period, availableDays: Collection<LocalDate>): TimelineFramesV1Dto {
        val frames = period.frameDays(availableDays)
        val frameIndex = frames.withIndex().associate { (index, day) -> day to index }
        val rows = if (frames.isEmpty()) {
            emptyList()
        } else {
            timelineLoadLimiter.load { relayLocationRepositoryImpl.findTimelineLocations(frames) }
        }
        val latitudes = ArrayList<Double>()
        val longitudes = ArrayList<Double>()
        val types = ArrayList<Int>()
        val online = ArrayList<Int>()
        // Rows are ordered by location and type, so the rows of an entry follow each other
        rows.forEach { row ->
            val bit = 1 shl (frameIndex[row.day] ?: return@forEach)
            val last = types.lastIndex
            val sameEntry = last >= 0 && types[last] == row.type &&
                latitudes[last] == row.latitude.toDouble() && longitudes[last] == row.longitude.toDouble()
            if (sameEntry) {
                online[last] = online[last] or bit
            } else {
                latitudes.add(row.latitude.toDouble())
                longitudes.add(row.longitude.toDouble())
                types.add(row.type)
                online.add(bit)
            }
        }
        return TimelineFramesV1Dto(
            step = period.step.label,
            period = period.label,
            frames = frames.map { it.toString() },
            latitudes = latitudes.toDoubleArray(),
            longitudes = longitudes.toDoubleArray(),
            types = types.toIntArray(),
            online = online.toIntArray(),
        )
    }
}
