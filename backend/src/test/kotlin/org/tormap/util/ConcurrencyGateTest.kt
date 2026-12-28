package org.tormap.util

import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.StringSpec
import io.kotest.matchers.longs.shouldBeLessThan
import io.kotest.matchers.shouldBe
import java.util.concurrent.Callable
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class ConcurrencyGateTest :
    StringSpec({
        class Busy : Exception()

        "only a bounded number of callers waits, further ones are turned away at once" {
            val gate = ConcurrencyGate(permits = 1, maxWaiting = 2, waitMillis = 20_000)
            val started = CountDownLatch(1)
            val finish = CountDownLatch(1)
            val executor = Executors.newCachedThreadPool()
            try {
                val running = executor.submit(
                    Callable {
                        gate.run(::Busy) {
                            started.countDown()
                            finish.await(10, TimeUnit.SECONDS)
                        }
                    },
                )
                started.await(10, TimeUnit.SECONDS) shouldBe true

                val begin = System.nanoTime()
                val others = (1..10).map { number -> executor.submit(Callable { gate.run(::Busy) { number } }) }
                while (others.count { it.isDone } < 8 && System.nanoTime() - begin < 10_000_000_000) Thread.sleep(5)
                // Far below the time a caller may wait
                TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - begin) shouldBeLessThan 5_000
                others.count { it.isDone } shouldBe 8
                others.filter { it.isDone }.forEach {
                    (shouldThrow<ExecutionException> { it.get() }.cause is Busy) shouldBe true
                }

                val waiting = others.filterNot { it.isDone }
                finish.countDown()
                running.get(10, TimeUnit.SECONDS) shouldBe true
                // The two that waited run after all
                waiting.map { others.indexOf(it) + 1 } shouldBe waiting.map { it.get(10, TimeUnit.SECONDS) }
            } finally {
                finish.countDown()
                executor.shutdownNow()
            }
        }

        "a caller that waited too long is turned away and frees its place" {
            val gate = ConcurrencyGate(permits = 1, maxWaiting = 1, waitMillis = 20)
            gate.run(::Busy) {
                repeat(2) {
                    val waiter = Executors.newSingleThreadExecutor()
                    try {
                        val result = waiter.submit(Callable { gate.run(::Busy) { "ran" } })
                        (shouldThrow<ExecutionException> { result.get() }.cause is Busy) shouldBe true
                    } finally {
                        waiter.shutdown()
                    }
                }
            }
            gate.run(::Busy) { "next" } shouldBe "next"
        }

        "a failed block gives its permit back" {
            val gate = ConcurrencyGate(permits = 1, maxWaiting = 0, waitMillis = 0)
            shouldThrow<IllegalStateException> { gate.run(::Busy) { error("failed") } }
            gate.run(::Busy) { "next" } shouldBe "next"
        }
    })
