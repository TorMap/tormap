package org.tormap.config

import com.github.benmanes.caffeine.cache.Caffeine
import org.springframework.cache.CacheManager
import org.springframework.cache.annotation.EnableCaching
import org.springframework.cache.caffeine.CaffeineCacheManager
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import java.time.Duration

@Configuration
@EnableCaching
class CacheConfig {
    companion object {
        const val RELAY_LOCATION_DISTINCT_DAYS = "RELAY_LOCATION_DISTINCT_DAYS"
        const val RELAY_LOCATION_DISTINCT_DAYS_KEY = "RELAY_LOCATION_DISTINCT_DAYS_KEY"
        const val RELAY_DAILY_COUNTS = "RELAY_DAILY_COUNTS"
        const val RELAY_DAILY_COUNTS_KEY = "RELAY_DAILY_COUNTS_KEY"
        const val RELAY_LOCATIONS_PER_DAY = "RELAY_LOCATIONS_OF_DAY"
        const val API_V1_RELAYS_PER_DAY = "API_V1_RELAYS_PER_DAY"
        const val COUNTRY_USAGE_PER_DAY = "COUNTRY_USAGE_PER_DAY"
        const val REVERSE_DNS_LOOKUPS = "REVERSE_DNS_LOOKUPS"
        const val LITE_MAP_IMAGES = "LITE_MAP_IMAGES"
        const val AUTONOMOUS_SYSTEMS_PER_MONTH = "AUTONOMOUS_SYSTEMS_PER_MONTH"
        const val API_V1_FAMILIES_PER_MONTH = "API_V1_FAMILIES_PER_MONTH"
        const val API_V1_TRAFFIC_PER_DAY = "API_V1_TRAFFIC_PER_DAY"
        const val API_V1_TIMELINE_PER_MONTH = "API_V1_TIMELINE_PER_MONTH"
        const val API_V1_TIMELINE_FRAMES = "API_V1_TIMELINE_FRAMES"
    }

    @Bean
    fun cacheManager(): CacheManager = CaffeineCacheManager().apply {
        // Only the caches registered below exist. Unknown names fail instead of creating unbounded caches.
        setCacheNames(emptyList())
        registerCustomCache(
            RELAY_LOCATION_DISTINCT_DAYS,
            // 1 entry ~= 250–300 KB for ~6,700 days (2007-10 to 2026-05)
            Caffeine.newBuilder().maximumSize(1).recordStats().build(),
        )
        registerCustomCache(
            RELAY_DAILY_COUNTS,
            // 1 entry ~= 400 KB for ~6,700 days (4 numbers per day)
            Caffeine.newBuilder().maximumSize(1).recordStats().build(),
        )
        registerCustomCache(
            RELAY_LOCATIONS_PER_DAY,
            // Relay locations of a day for TorMap Lite and the old frontend endpoint. Filled on request only.
            // 1 entry ~= 2.5 MB of memory -> 10 entries ~= 25 MB of memory
            Caffeine.newBuilder().maximumSize(10).recordStats().build(),
        )
        registerCustomCache(
            API_V1_RELAYS_PER_DAY,
            // Relays of a day for the public API v1 (map, CLI and other clients), warmed up by CacheService after
            // each import. 1 entry ~= 3.5 MB of memory -> 40 entries ~= 140 MB of memory
            Caffeine.newBuilder().maximumSize(40).recordStats().build(),
        )
        registerCustomCache(
            COUNTRY_USAGE_PER_DAY,
            // 1 entry ~= 15 KB for ~250 countries -> 400 entries ~= 6 MB of memory
            Caffeine.newBuilder().maximumSize(400).recordStats().build(),
        )
        registerCustomCache(
            REVERSE_DNS_LOOKUPS,
            Caffeine.newBuilder()
                // 1 entry ~= 0.5 KB of memory -> 10,000 entries ~= 5 MB of memory
                .maximumSize(10_000)
                // 6h TTL balances DNS freshness for relay monitoring with cache efficiency
                .expireAfterWrite(Duration.ofHours(6))
                .recordStats()
                .build(),
        )
        registerCustomCache(
            AUTONOMOUS_SYSTEMS_PER_MONTH,
            Caffeine.newBuilder()
                // 1 entry ~= 100 KB for ~2,500 autonomous systems -> 24 entries ~= 2.4 MB of memory
                .maximumSize(24)
                // New relays get their autonomous system in the background, so the list is refreshed after a while
                .expireAfterWrite(Duration.ofHours(1))
                .recordStats()
                .build(),
        )
        registerCustomCache(
            API_V1_FAMILIES_PER_MONTH,
            Caffeine.newBuilder()
                // 1 entry ~= 300 KB for ~500 families with ~3,000 members -> 12 entries ~= 4 MB of memory
                .maximumSize(12)
                // Families are computed in the background after new descriptors arrived
                .expireAfterWrite(Duration.ofHours(1))
                .recordStats()
                .build(),
        )
        registerCustomCache(
            API_V1_TRAFFIC_PER_DAY,
            Caffeine.newBuilder()
                // 1 entry ~= 1.5 MB for ~10,000 relays -> 40 entries ~= 60 MB of memory
                .maximumSize(40)
                // Recent days get more traffic with each hourly import of extra-info descriptors
                .expireAfterWrite(Duration.ofHours(1))
                .recordStats()
                .build(),
        )
        registerCustomCache(
            API_V1_TIMELINE_FRAMES,
            Caffeine.newBuilder()
                // 1 entry ~= 150 KB for ~3,000 locations and types -> 240 entries ~= 36 MB of memory. Covers the
                // whole history for months (20 years) and weeks (80 quarters), and 140 months for days.
                .maximumSize(240)
                // The latest period grows with every import
                .expireAfterWrite(Duration.ofHours(1))
                .recordStats()
                .build(),
        )
        registerCustomCache(
            API_V1_TIMELINE_PER_MONTH,
            Caffeine.newBuilder()
                // 1 entry ~= 400 KB for ~15,000 relays, locations and types -> 48 entries ~= 20 MB of memory
                .maximumSize(48)
                // The latest month grows with every import
                .expireAfterWrite(Duration.ofHours(1))
                .recordStats()
                .build(),
        )
        registerCustomCache(
            LITE_MAP_IMAGES,
            Caffeine.newBuilder()
                // 1 entry ~= 50–150 KB of PNG -> 100 entries ~= 15 MB of memory
                .maximumSize(100)
                // Days are reprocessed when new descriptors arrive, so images are redrawn after a while
                .expireAfterWrite(Duration.ofHours(1))
                .recordStats()
                .build(),
        )
    }
}
