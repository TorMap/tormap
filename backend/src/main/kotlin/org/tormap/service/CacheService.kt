package org.tormap.service

import org.springframework.cache.CacheManager
import org.springframework.scheduling.annotation.Async
import org.springframework.stereotype.Service
import org.tormap.config.CacheConfig
import org.tormap.database.repository.RelayLocationRepositoryImpl
import org.tormap.util.logger
import java.time.LocalDate
import java.time.YearMonth
import java.util.concurrent.CompletableFuture

@Service
class CacheService(
    private val cacheManager: CacheManager,
    private val relayLocationRepositoryImpl: RelayLocationRepositoryImpl,
    private val coalesceService: CoalesceService,
    private val apiV1RelaysOfDayService: ApiV1RelaysOfDayService,
) {
    private val logger = logger()

    fun cacheRelayLocationDistinctDays(): CompletableFuture<Void> =
        coalesceService.submitAsync("cacheRelayLocationDistinctDays") {
            logger.info("Caching distinct relay location days")
            cacheManager.getCache(CacheConfig.RELAY_LOCATION_DISTINCT_DAYS)?.put(
                CacheConfig.RELAY_LOCATION_DISTINCT_DAYS_KEY,
                relayLocationRepositoryImpl.findDistinctDays(),
            )
        }

    fun cacheRelayDailyCounts(): CompletableFuture<Void> = coalesceService.submitAsync("cacheRelayDailyCounts") {
        logger.info("Caching daily relay counts")
        cacheManager.getCache(CacheConfig.RELAY_DAILY_COUNTS)?.put(
            CacheConfig.RELAY_DAILY_COUNTS_KEY,
            relayLocationRepositoryImpl.findDailyRelayCounts(),
        )
    }

    fun cacheRelayLocationsPerDay(months: Set<String>): CompletableFuture<Void> {
        logger.info("Caching relay locations for each day of months: {}", months.joinToString(", "))
        val futures = months.map { month ->
            coalesceService.submitAsync("cacheRelayLocationsPerDay-$month") {
                // Families get new IDs when a month is reprocessed, so the families must match the days again
                cacheManager.getCache(CacheConfig.API_V1_FAMILIES_PER_MONTH)?.evict(month)
                cacheManager.getCache(CacheConfig.API_V1_TIMELINE_PER_MONTH)?.evict(month)
                TimelineFramesService.Period.containing(YearMonth.parse(month)).forEach {
                    cacheManager.getCache(CacheConfig.API_V1_TIMELINE_FRAMES)?.evict(it)
                }
                val yearMonth = YearMonth.parse(month)
                yearMonth.atDay(1).datesUntil(yearMonth.plusMonths(1).atDay(1)).forEach {
                    val day = it.toString()
                    // The map and the CLI read /v1/days/{day}/relays, so its cache is warmed up. The old
                    // /relay/location/day/{day} (TorMap Lite) is filled on request, so its entry is cleared for the
                    // reprocessed day.
                    cacheManager.getCache(CacheConfig.RELAY_LOCATIONS_PER_DAY)?.evict(day)
                    val relaysOfDay = apiV1RelaysOfDayService.load(it)
                    if (relaysOfDay.relays.isNotEmpty()) {
                        cacheManager.getCache(CacheConfig.API_V1_RELAYS_PER_DAY)?.put(day, relaysOfDay)
                    } else {
                        cacheManager.getCache(CacheConfig.API_V1_RELAYS_PER_DAY)?.evict(day)
                    }
                }
            }
        }
        return CompletableFuture.allOf(*futures.toTypedArray())
    }

    /**
     * Fills the caches that the map, TorMap Lite and the API read first: the days with data, the daily counts and the
     * relays of the latest [dayCount] days. Without it, the first requests after a restart wait for the database.
     * @return a future that completes once the caches are filled (also if a part failed)
     */
    fun warmUp(dayCount: Int): CompletableFuture<Void> {
        logger.info("Warming up the caches with the latest {} days", dayCount)
        return CompletableFuture.allOf(cacheRelayLocationDistinctDays(), cacheRelayDailyCounts())
            .exceptionally { null }
            .thenCompose {
                coalesceService.submitAsync("cacheLatestDays") {
                    // Read from the cache filled just before, the query takes seconds
                    val days = cacheManager.getCache(CacheConfig.RELAY_LOCATION_DISTINCT_DAYS)
                        ?.get(CacheConfig.RELAY_LOCATION_DISTINCT_DAYS_KEY)?.get() as? Set<*>
                        ?: relayLocationRepositoryImpl.findDistinctDays()
                    days.filterIsInstance<LocalDate>().sortedDescending().take(dayCount).forEach { day ->
                        val relaysOfDay = apiV1RelaysOfDayService.load(day)
                        if (relaysOfDay.relays.isNotEmpty()) {
                            cacheManager.getCache(CacheConfig.API_V1_RELAYS_PER_DAY)?.put(day.toString(), relaysOfDay)
                        }
                    }
                }
            }
    }

    @Async
    fun evictRelayLocationsPerDay(months: Set<String>): CompletableFuture<Void> {
        logger.info("Evicting cache of relay locations per day for months: ${months.joinToString(", ")}")
        months.forEach { month ->
            cacheManager.getCache(CacheConfig.API_V1_FAMILIES_PER_MONTH)?.evict(month)
            cacheManager.getCache(CacheConfig.API_V1_TIMELINE_PER_MONTH)?.evict(month)
            TimelineFramesService.Period.containing(YearMonth.parse(month)).forEach {
                cacheManager.getCache(CacheConfig.API_V1_TIMELINE_FRAMES)?.evict(it)
            }
            val yearMonth = YearMonth.parse(month)
            yearMonth.atDay(1).datesUntil(yearMonth.plusMonths(1).atDay(1)).forEach {
                cacheManager.getCache(CacheConfig.RELAY_LOCATIONS_PER_DAY)?.evict(it.toString())
                cacheManager.getCache(CacheConfig.API_V1_RELAYS_PER_DAY)?.evict(it.toString())
            }
        }
        return CompletableFuture.completedFuture(null)
    }
}
