package org.tormap.config

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import jakarta.servlet.http.HttpServletResponseWrapper
import org.springframework.http.CacheControl
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpStatus
import org.springframework.web.filter.OncePerRequestFilter

/**
 * Replaces the public Cache-Control header, which [HttpCachingConfig] sets before the handler runs, with no-store when
 * the response turns out to be a transient error (429 or 5xx, e.g. a busy relay search or map renderer). Otherwise a
 * shared cache could serve that error to everyone for the whole max-age. An exception that leaves the handler (e.g. a
 * database error) becomes a 500 in the servlet container, outside the wrapper, so it gets no-store as well.
 */
class TransientErrorNoStoreFilter : OncePerRequestFilter() {
    override fun doFilterInternal(request: HttpServletRequest, response: HttpServletResponse, chain: FilterChain) {
        try {
            chain.doFilter(request, NoStoreOnTransientError(response))
        } catch (e: Exception) {
            if (!response.isCommitted) {
                response.setHeader(HttpHeaders.CACHE_CONTROL, CacheControl.noStore().headerValue)
            }
            throw e
        }
    }

    private class NoStoreOnTransientError(response: HttpServletResponse) : HttpServletResponseWrapper(response) {
        override fun setStatus(sc: Int) {
            noStoreIfTransient(sc)
            super.setStatus(sc)
        }

        override fun sendError(sc: Int) {
            noStoreIfTransient(sc)
            super.sendError(sc)
        }

        override fun sendError(sc: Int, msg: String?) {
            noStoreIfTransient(sc)
            super.sendError(sc, msg)
        }

        private fun noStoreIfTransient(status: Int) {
            if (isTransientError(status) && !isCommitted) {
                setHeader(HttpHeaders.CACHE_CONTROL, CacheControl.noStore().headerValue)
            }
        }
    }

    companion object {
        fun isTransientError(status: Int) = status == HttpStatus.TOO_MANY_REQUESTS.value() || status >= 500
    }
}
