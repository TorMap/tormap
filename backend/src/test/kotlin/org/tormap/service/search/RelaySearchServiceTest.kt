package org.tormap.service.search

import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.StringSpec
import io.kotest.matchers.shouldBe
import io.mockk.every
import io.mockk.mockk
import org.springframework.dao.DataAccessResourceFailureException
import org.springframework.http.HttpStatus
import org.springframework.jdbc.UncategorizedSQLException
import java.sql.SQLException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class RelaySearchServiceTest :
    StringSpec({
        val query = RelaySearchQuery(nicknamePattern = "relay", limit = 2)

        "tells whether there are more relays than the page holds" {
            val repository = mockk<RelaySearchRepository>()
            every { repository.search(query) } returns List(3) { mockk(relaxed = true) }
            RelaySearchService(repository).search(query).run {
                relays.size shouldBe 2
                hasMore shouldBe true
            }
            every { repository.search(query) } returns List(2) { mockk(relaxed = true) }
            RelaySearchService(repository).search(query).hasMore shouldBe false
        }

        "a cancelled query is 503, other database errors stay errors" {
            val repository = mockk<RelaySearchRepository>()
            every { repository.search(query) } throws
                UncategorizedSQLException("search", "SELECT", SQLException("canceled", "57014"))
            shouldThrow<RelaySearchRejectedException> { RelaySearchService(repository).search(query) }.status shouldBe
                HttpStatus.SERVICE_UNAVAILABLE

            every { repository.search(query) } throws DataAccessResourceFailureException("down")
            shouldThrow<DataAccessResourceFailureException> { RelaySearchService(repository).search(query) }
        }

        "only a few searches run at once, and their permits are returned" {
            val repository = mockk<RelaySearchRepository>()
            val running = CountDownLatch(RelaySearchService.MAX_CONCURRENT_SEARCHES)
            val release = CountDownLatch(1)
            every { repository.search(query) } answers {
                running.countDown()
                release.await(10, TimeUnit.SECONDS)
                emptyList()
            }
            val service = RelaySearchService(repository)
            val executor = Executors.newFixedThreadPool(RelaySearchService.MAX_CONCURRENT_SEARCHES)
            try {
                val searches =
                    List(RelaySearchService.MAX_CONCURRENT_SEARCHES) { executor.submit { service.search(query) } }
                running.await(10, TimeUnit.SECONDS) shouldBe true
                shouldThrow<RelaySearchRejectedException> { service.search(query) }.status shouldBe
                    HttpStatus.TOO_MANY_REQUESTS
                release.countDown()
                searches.forEach { it.get(10, TimeUnit.SECONDS) }
                service.search(query).relays shouldBe emptyList()
            } finally {
                executor.shutdownNow()
            }
        }
    })
