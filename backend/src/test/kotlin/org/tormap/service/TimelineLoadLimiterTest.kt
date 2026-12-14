package org.tormap.service

import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.StringSpec
import io.kotest.matchers.shouldBe
import org.springframework.http.HttpStatus
import org.springframework.web.server.ResponseStatusException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

class TimelineLoadLimiterTest :
    StringSpec({
        "a load without a free permit is answered with 503, a later one runs again" {
            val limiter = TimelineLoadLimiter(permits = 1, waitMillis = 50)
            val started = CountDownLatch(1)
            val finish = CountDownLatch(1)
            val running = thread {
                limiter.load {
                    started.countDown()
                    finish.await(10, TimeUnit.SECONDS)
                }
            }
            started.await(10, TimeUnit.SECONDS) shouldBe true

            val exception = shouldThrow<ResponseStatusException> { limiter.load { "second" } }
            exception.statusCode shouldBe HttpStatus.SERVICE_UNAVAILABLE

            finish.countDown()
            running.join()
            limiter.load { "third" } shouldBe "third"
        }

        "a failed load gives its permit back" {
            val limiter = TimelineLoadLimiter(permits = 1, waitMillis = 50)
            shouldThrow<IllegalStateException> { limiter.load { error("database error") } }
            limiter.load { "next" } shouldBe "next"
        }
    })
