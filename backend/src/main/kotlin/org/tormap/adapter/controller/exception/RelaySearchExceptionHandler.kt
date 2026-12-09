package org.tormap.adapter.controller.exception

import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.RestControllerAdvice
import org.tormap.service.search.InvalidRelaySearchException
import org.tormap.service.search.RelaySearchRejectedException

/**
 * Tells clients of the relay search why a search failed, e.g. which parameter is malformed. Spring Boot hides the
 * message of other errors. These messages are fixed texts that never repeat the request's values.
 */
@RestControllerAdvice
class RelaySearchExceptionHandler {
    @ExceptionHandler(InvalidRelaySearchException::class)
    fun handleInvalidSearch(exception: InvalidRelaySearchException) = body(HttpStatus.BAD_REQUEST, exception.message)

    @ExceptionHandler(RelaySearchRejectedException::class)
    fun handleRejectedSearch(exception: RelaySearchRejectedException) = body(exception.status, exception.message)

    private fun body(status: HttpStatus, message: String?): ResponseEntity<Map<String, Any>> =
        ResponseEntity.status(status).body(
            mapOf("status" to status.value(), "error" to status.reasonPhrase, "message" to message.orEmpty()),
        )
}
