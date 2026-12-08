package org.tormap.service

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.boot.context.event.ApplicationReadyEvent
import org.springframework.context.event.EventListener
import org.springframework.stereotype.Component

/**
 * Fills the main caches right after startup instead of after the next import. Disabled together with the scheduled
 * jobs (tests), so it does not fill caches while tests run.
 */
@Component
@ConditionalOnProperty(prefix = "tormap.scheduling", name = ["enabled"], havingValue = "true", matchIfMissing = true)
class StartupCacheWarmUp(private val cacheService: CacheService) {
    @EventListener(ApplicationReadyEvent::class)
    fun warmUp() {
        // Runs in the background, the backend answers requests meanwhile
        cacheService.warmUp(DAYS_TO_WARM_UP)
    }

    companion object {
        /** The map opens on the latest day, visitors mostly step back a few days. 1 day ~= 3.5 MB of memory. */
        const val DAYS_TO_WARM_UP = 7
    }
}
