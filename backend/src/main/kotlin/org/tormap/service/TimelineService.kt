package org.tormap.service

import org.springframework.cache.annotation.Cacheable
import org.springframework.stereotype.Service
import org.tormap.adapter.dto.v1.TimelineMonthV1Dto
import org.tormap.config.CacheConfig
import org.tormap.database.repository.RelayLocationRepositoryImpl
import java.time.YearMonth

/**
 * The relays of a month in the compact form the map plays like a video
 */
@Service
class TimelineService(
    private val relayLocationRepositoryImpl: RelayLocationRepositoryImpl,
    private val timelineLoadLimiter: TimelineLoadLimiter,
) {
    // Months without relays are not cached, so requests for made-up months can not evict real ones. The key is the
    // month as text, which CacheService uses to evict reprocessed months.
    @Cacheable(CacheConfig.API_V1_TIMELINE_PER_MONTH, key = "#month.toString()", unless = "#result.types.length == 0")
    fun getMonth(month: YearMonth): TimelineMonthV1Dto {
        val entries = timelineLoadLimiter.load {
            relayLocationRepositoryImpl.findTimelineEntries(month.atDay(1), month.plusMonths(1).atDay(1))
        }
        return TimelineMonthV1Dto(
            month = month.toString(),
            latitudes = DoubleArray(entries.size) { entries[it].latitude.toDouble() },
            longitudes = DoubleArray(entries.size) { entries[it].longitude.toDouble() },
            types = IntArray(entries.size) { entries[it].type },
            days = IntArray(entries.size) { entries[it].days },
        )
    }
}
