package org.tormap.util

import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream
import java.time.Duration
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

/**
 * Closes [delegate] once [timeout] has passed, so a server that sends a body too slowly or stops sending can not block
 * the reader forever. The request timeout of the JDK's HttpClient only covers the wait for the response headers. A
 * read that is blocked or started after the deadline fails with an [IOException].
 */
class DeadlineInputStream(delegate: InputStream, private val timeout: Duration) : FilterInputStream(delegate) {
    @Volatile
    private var expired = false

    private val closer = SCHEDULER.schedule(
        {
            expired = true
            try {
                delegate.close()
            } catch (_: IOException) {
                // The reader gets the timeout either way
            }
        },
        timeout.toMillis(),
        TimeUnit.MILLISECONDS,
    )

    override fun read(): Int = beforeDeadline { super.read() }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int =
        beforeDeadline { super.read(buffer, offset, length) }

    override fun close() {
        closer.cancel(false)
        super.close()
    }

    private inline fun beforeDeadline(read: () -> Int): Int {
        val result = try {
            read()
        } catch (exception: IOException) {
            if (expired) throw timeoutException(exception)
            throw exception
        }
        if (expired) throw timeoutException(null)
        return result
    }

    private fun timeoutException(cause: IOException?) = IOException("The download took longer than $timeout", cause)

    private companion object {
        val SCHEDULER: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor { runnable ->
            Thread(runnable, "download-deadline").apply { isDaemon = true }
        }
    }
}
