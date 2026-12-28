package org.tormap.service.search

import org.springframework.dao.DataAccessException
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.tormap.adapter.dto.v1.RelaySearchV1Dto
import org.tormap.util.ConcurrencyGate
import java.sql.SQLException

/**
 * Runs relay searches across all months. Searches are not cached, as their parameters are free, so only a few may run
 * at once: a client that sends many broad searches can not take all database connections.
 */
@Service
class RelaySearchService(private val relaySearchRepository: RelaySearchRepository) {
    companion object {
        const val MAX_CONCURRENT_SEARCHES = 4
        private const val WAIT_FOR_SEARCH_MILLIS = 2_000L
        private const val QUERY_CANCELED_SQL_STATE = "57014"
    }

    private val searches =
        ConcurrencyGate(MAX_CONCURRENT_SEARCHES, ConcurrencyGate.DEFAULT_MAX_WAITING, WAIT_FOR_SEARCH_MILLIS)

    fun search(query: RelaySearchQuery): RelaySearchV1Dto {
        val relays = try {
            searches.run(
                busy = {
                    RelaySearchRejectedException(
                        HttpStatus.TOO_MANY_REQUESTS,
                        "Too many searches at once. Try again later.",
                    )
                },
                block = { relaySearchRepository.search(query) },
            )
        } catch (exception: DataAccessException) {
            if ((exception.mostSpecificCause as? SQLException)?.sqlState == QUERY_CANCELED_SQL_STATE) {
                throw RelaySearchRejectedException(
                    HttpStatus.SERVICE_UNAVAILABLE,
                    "The search took too long. Narrow it down, e.g. with 'from' and 'to'.",
                )
            }
            throw exception
        }
        return RelaySearchV1Dto(
            relays = relays.take(query.limit),
            offset = query.offset,
            limit = query.limit,
            hasMore = relays.size > query.limit,
        )
    }
}

/** A valid search that was not run (429) or cancelled (503) */
class RelaySearchRejectedException(val status: HttpStatus, message: String) : RuntimeException(message)
