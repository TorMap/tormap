package org.tormap.util

import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.StringSpec
import io.kotest.matchers.longs.shouldBeLessThan
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import java.io.ByteArrayInputStream
import java.io.IOException
import java.io.InputStream
import java.time.Duration
import java.util.concurrent.CountDownLatch

class DeadlineInputStreamTest :
    StringSpec({
        "a body read within the deadline is returned unchanged" {
            DeadlineInputStream(ByteArrayInputStream("feed".toByteArray()), Duration.ofSeconds(5)).use {
                it.readBytes().decodeToString() shouldBe "feed"
            }
        }

        "a read that blocks past the deadline fails instead of hanging" {
            // Like the body stream of the JDK's HttpClient: read blocks until data arrives or the stream is closed
            val stalled = object : InputStream() {
                private val closed = CountDownLatch(1)

                override fun read(): Int {
                    closed.await()
                    throw IOException("closed")
                }

                override fun close() = closed.countDown()
            }
            val start = System.nanoTime()
            val exception = shouldThrow<IOException> {
                DeadlineInputStream(stalled, Duration.ofMillis(200)).use { it.read() }
            }
            exception.message shouldContain "took longer than"
            Duration.ofNanos(System.nanoTime() - start).toMillis() shouldBeLessThan 5_000
        }
    })
