package org.tormap.util

import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit

/**
 * Lets [permits] expensive blocks run at once. Further callers wait up to [waitMillis], but at most [maxWaiting] of
 * them: every waiting request holds one of Tomcat's request threads, so without this bound a burst of slow requests
 * could take all threads and block the cheap requests too. Callers beyond the bound are turned away at once.
 */
class ConcurrencyGate(permits: Int, maxWaiting: Int, private val waitMillis: Long) {
    companion object {
        /** All gates together stay well below Tomcat's 200 request threads */
        const val DEFAULT_MAX_WAITING = 20
    }

    private val running = Semaphore(permits)
    private val waiting = Semaphore(maxWaiting)

    /**
     * Runs [block] and returns its result, or throws the exception of [busy] if there is no permit in time
     */
    fun <T> run(busy: () -> Exception, block: () -> T): T {
        if (!acquire()) throw busy()
        try {
            return block()
        } finally {
            running.release()
        }
    }

    private fun acquire(): Boolean {
        if (running.tryAcquire()) return true
        if (!waiting.tryAcquire()) return false
        try {
            return running.tryAcquire(waitMillis, TimeUnit.MILLISECONDS)
        } finally {
            waiting.release()
        }
    }
}
