package org.tormap.cli

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.URI
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.zip.GZIPInputStream

/** A failure the user should see as one line, e.g. an unreachable server or a malformed response. */
class ApiException(message: String) : Exception(message)

/**
 * Read-only client of the TorMap API v1 (api/openapi-v1.json). Uses only the JDK, so it runs in native images.
 *
 * Responses are parsed into JSON trees rather than classes: fields added by a newer server are kept when the
 * output is JSON, and the CLI reads only the fields listed in [Fields], which the contract tests check against the spec.
 */
class ApiClient(
    baseUrl: String,
    private val proxy: Proxy = Proxy.NO_PROXY,
    private val timeoutMillis: Int = 30_000,
    private val cache: ResponseCache? = null,
) {
    companion object {
        const val DEFAULT_URL = "https://api.tormap.org"

        // A day of relays is about 3 MB of JSON; anything far larger is not a TorMap response
        private const val MAX_RESPONSE_BYTES = 64L * 1024 * 1024
        private val FINGERPRINT = Regex("^[0-9A-F]{40}$")
        private val DAY = Regex("^\\d{4}-\\d{2}-\\d{2}$")

        private fun isDay(value: String) =
            DAY.matches(value) && runCatching { java.time.LocalDate.parse(value) }.isSuccess

        /** Parses `socks5h://host:port`, `socks5://host:port` or `http://host:port`. */
        fun parseProxy(value: String): Proxy {
            val uri = try {
                URI(value.trim())
            } catch (_: Exception) {
                null
            }
            val host = uri?.host
            val port = uri?.port ?: -1
            if (uri == null || host == null || port !in 1..65535) {
                throw ApiException("The proxy must look like socks5h://127.0.0.1:9050 or http://proxy:8080.")
            }
            // Unresolved, so the proxy host is looked up only when a request is sent. The API host name is always
            // resolved by a SOCKS proxy, see request()
            val address = InetSocketAddress.createUnresolved(host, port)
            return when (uri.scheme?.lowercase()) {
                "socks5h", "socks5", "socks" -> Proxy(Proxy.Type.SOCKS, address)
                "http" -> Proxy(Proxy.Type.HTTP, address)
                else -> throw ApiException("Unsupported proxy scheme '${uri.scheme}'. Use socks5h:// or http://.")
            }
        }
    }

    private val baseUri: URI = try {
        URI(baseUrl.trim().trimEnd('/') + "/")
    } catch (_: Exception) {
        throw ApiException("The API URL '$baseUrl' is not a valid URL.")
    }.also {
        if (it.scheme?.lowercase() !in setOf("http", "https") || it.host == null) {
            throw ApiException("The API URL must start with https:// or http://.")
        }
    }

    private val json = Json { ignoreUnknownKeys = true }

    /** The days with data. They are checked, because they become paths, cache lifetimes and dates in the commands. */
    fun days(): List<String> {
        val days =
            getCached("v1/days", ResponseCache.SHORT) as? JsonArray
                ?: throw ApiException("The API returned an invalid list of days.")
        return days.map { element ->
            (element as? JsonPrimitive)?.content?.takeIf(::isDay)
                ?: throw ApiException("The API returned an invalid day.")
        }
    }

    fun latestDay(): String = days().lastOrNull() ?: throw ApiException("The API has no relay data yet.")

    fun relaysOfDay(day: String): JsonArray =
        getCached("v1/days/${encode(day)}/relays", ResponseCache.ttlForDay(day)).objects("v1/days/$day/relays")

    /** The relay details of a month, or null if the relay was not seen in that month. */
    fun relay(fingerprint: String, month: String?): JsonObject? {
        // The fingerprint can come from a list of relays the API returned
        if (!FINGERPRINT.matches(fingerprint)) throw ApiException("The API returned an invalid fingerprint.")
        val query = month?.let { "?month=${encode(it)}" }.orEmpty()
        return get("v1/relays/$fingerprint$query")?.let {
            it as? JsonObject
                ?: throw unexpected("v1/relays/$fingerprint")
        }
    }

    /** Every month with details of the relay, oldest first. Empty if the relay was never seen. */
    fun relayMonths(fingerprint: String): JsonArray {
        if (!FINGERPRINT.matches(fingerprint)) throw ApiException("The API returned an invalid fingerprint.")
        return get("v1/relays/$fingerprint/months")?.objects("v1/relays/$fingerprint/months") ?: JsonArray(emptyList())
    }

    /**
     * One page of a relay search across all months (`/v1/search/relays`). The parameters are passed on as given; the
     * server validates them and answers malformed ones with a message.
     */
    fun searchRelays(parameters: List<Pair<String, String>>): JsonObject {
        val query = parameters.joinToString("&") { (name, value) -> "$name=${encode(value)}" }
        val path = "v1/search/relays?$query"
        val page = required(path) as? JsonObject ?: throw unexpected("v1/search/relays")
        if (page["relays"] !is JsonArray) throw unexpected("v1/search/relays")
        page["relays"]!!.objects("v1/search/relays")
        return page
    }

    fun family(id: Long): JsonArray = get("v1/families/$id")?.objects("v1/families/$id") ?: JsonArray(emptyList())

    fun autonomousSystems(month: String): JsonArray =
        required("v1/autonomous-systems/${encode(month)}").objects("v1/autonomous-systems/$month")

    fun dailyCounts(from: String?, to: String?): JsonArray {
        val query = listOfNotNull(from?.let { "from=${encode(it)}" }, to?.let { "to=${encode(it)}" }).joinToString("&")
        return required(
            "v1/statistics/daily-counts" + if (query.isEmpty()) "" else "?$query",
        ).objects("v1/statistics/daily-counts")
    }

    fun countryUsage(day: String): JsonArray =
        required("v1/country-usage/${encode(day)}").objects("v1/country-usage/$day")

    fun events(): JsonArray = required("v1/events").objects("v1/events")

    /** A list of objects, as every list endpoint returns. Anything else is an error instead of a crash in the commands. */
    private fun JsonElement.objects(path: String): JsonArray =
        (this as? JsonArray)?.takeIf { array -> array.all { it is JsonObject } } ?: throw unexpected(path)

    private fun unexpected(path: String) = ApiException("The API returned an unexpected response for /$path.")

    private fun encode(value: String) = URLEncoder.encode(value, StandardCharsets.UTF_8)

    private fun getCached(path: String, ttl: java.time.Duration): JsonElement {
        val key = baseUri.resolve(path).toString()
        val cached = cache?.read(key, ttl)
        if (cached != null && cached.fresh) return parse(cached.body, path)
        val response = request(path, ifNoneMatch = cached?.eTag)
        if (response.status == 304 && cached != null) {
            cache?.refresh(key)
            return parse(cached.body, path)
        }
        val body = response.body ?: throw notFound(path)
        val element = parse(body, path)
        // Empty lists are not cached: the day may get data later
        if (!(element is JsonArray && element.isEmpty())) cache?.write(key, body, response.eTag)
        return element
    }

    private fun get(path: String): JsonElement? = request(path).body?.let { parse(it, path) }

    private fun required(path: String): JsonElement = get(path) ?: throw notFound(path)

    private fun notFound(path: String) =
        ApiException("The API returned 404 for /$path. Does ${baseUri.host} run TorMap 4.3 or newer?")

    private fun parse(body: String, path: String): JsonElement = try {
        json.parseToJsonElement(body)
    } catch (_: Exception) {
        throw ApiException("The API returned invalid JSON for /$path.")
    }

    /** [body] is null for 404 and 304 Not Modified. */
    private class Response(val status: Int, val body: String?, val eTag: String?)

    private fun request(path: String, ifNoneMatch: String? = null): Response {
        if (proxy.type() != Proxy.Type.SOCKS) return send(path, ifNoneMatch, proxy)
        // The proxy's own host name may be resolved locally (e.g. "tor" in a Docker network), the API host may not:
        // HttpURLConnection would resolve it and send only its IP address to the proxy (see LocalDnsResolverProvider)
        val address = proxy.address() as InetSocketAddress
        val resolvedProxy = Proxy(Proxy.Type.SOCKS, InetSocketAddress(address.hostString, address.port))
        return LocalDns.refuse { send(path, ifNoneMatch, resolvedProxy) }
    }

    private fun send(path: String, ifNoneMatch: String?, proxy: Proxy): Response {
        val uri = baseUri.resolve(path)
        val connection = try {
            uri.toURL().openConnection(proxy) as HttpURLConnection
        } catch (exception: IOException) {
            throw ApiException("Can not connect to ${baseUri.host}${viaProxy()}: ${exception.message}")
        }
        try {
            connection.connectTimeout = timeoutMillis
            connection.readTimeout = timeoutMillis
            // A redirect could lead to another host or from https to http, so it is an error instead
            connection.instanceFollowRedirects = false
            connection.setRequestProperty("Accept", "application/json")
            connection.setRequestProperty("Accept-Encoding", "gzip")
            connection.setRequestProperty("User-Agent", "tormap-cli/$VERSION")
            ifNoneMatch?.let { connection.setRequestProperty("If-None-Match", it) }
            val status = try {
                connection.responseCode
            } catch (exception: IOException) {
                throw ApiException(
                    "Can not reach ${baseUri.host}${viaProxy()}: ${exception.message ?: exception.javaClass.simpleName}",
                )
            }
            return when {
                status == 200 -> {
                    val body = try {
                        readBody(connection, connection.inputStream)
                    } catch (exception: IOException) {
                        // E.g. a timeout or reset during the download, or a body that is not the gzip it claims to be
                        throw ApiException(
                            "Can not read the response of ${baseUri.host}${viaProxy()}: ${exception.message ?: exception.javaClass.simpleName}",
                        )
                    }
                    Response(status, body, connection.getHeaderField("ETag"))
                }

                status == 304 && ifNoneMatch != null -> Response(status, null, null)

                status == 404 -> Response(status, null, null)

                status == 400 -> throw ApiException("The API rejected the request: ${errorMessage(connection)}")

                // Backends without API v1 deny unknown paths
                status == 403 -> throw ApiException(
                    "The API returned HTTP 403 for /$path. Does ${baseUri.host} run TorMap 4.3 or newer?",
                )

                else -> throw ApiException("The API returned HTTP $status for /$path.")
            }
        } finally {
            connection.disconnect()
        }
    }

    /** A failed connection can mean the proxy is down, so the error names it */
    private fun viaProxy(): String {
        val address = proxy.address() as? InetSocketAddress ?: return ""
        return " through the proxy ${address.hostString}:${address.port}"
    }

    private fun errorMessage(connection: HttpURLConnection): String {
        val body = connection.errorStream?.let { stream -> runCatching { readBody(connection, stream) }.getOrNull() }
        val message = body?.let {
            runCatching { json.parseToJsonElement(it).jsonObject["message"]?.jsonPrimitive?.content }.getOrNull()
        }
        return message?.takeIf { it.isNotBlank() } ?: "bad request"
    }

    private fun readBody(connection: HttpURLConnection, stream: InputStream): String {
        val decoded = if (connection.contentEncoding.equals(
                "gzip",
                ignoreCase = true,
            )
        ) {
            GZIPInputStream(stream)
        } else {
            stream
        }
        decoded.use { input ->
            val bytes = input.readNBytes((MAX_RESPONSE_BYTES + 1).toInt())
            if (bytes.size >
                MAX_RESPONSE_BYTES
            ) {
                throw ApiException("The API response is larger than ${MAX_RESPONSE_BYTES / 1024 / 1024} MB.")
            }
            return String(bytes, StandardCharsets.UTF_8)
        }
    }
}
