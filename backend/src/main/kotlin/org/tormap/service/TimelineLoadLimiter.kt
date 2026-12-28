package org.tormap.service

import org.springframework.http.HttpStatus
import org.springframework.stereotype.Component
import org.springframework.web.server.ResponseStatusException
import org.tormap.util.ConcurrencyGate

/**
 * Bounds the uncached timeline loads (a month of relay locations each) that run at once. Their caches can not hold
 * every month and period, so a client walking through all of them misses the cache on every request. Without a bound,
 * parallel misses would take all database connections from the map, the API and the scheduler. A load that gets no
 * permit in time, or finds too many others waiting, is answered with 503, which is not stored by shared caches
 * (TransientErrorNoStoreFilter).
 */
@Component
class TimelineLoadLimiter(
    permits: Int = MAX_CONCURRENT_LOADS,
    waitMillis: Long = WAIT_FOR_LOAD_MILLIS,
    maxWaiting: Int = ConcurrencyGate.DEFAULT_MAX_WAITING,
) {
    companion object {
        const val MAX_CONCURRENT_LOADS = 3
        private const val WAIT_FOR_LOAD_MILLIS = 10_000L
    }

    private val loads = ConcurrencyGate(permits, maxWaiting, waitMillis)

    fun <T> load(block: () -> T): T = loads.run(
        busy = { ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "The timeline is busy. Try again later.") },
        block = block,
    )
}
