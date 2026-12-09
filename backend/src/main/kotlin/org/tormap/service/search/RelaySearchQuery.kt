package org.tormap.service.search

import java.time.YearMonth
import java.time.format.DateTimeParseException

/**
 * A validated search for relays across all months. Built from untrusted request parameters by [parse], which throws an
 * [InvalidRelaySearchException] with a message for the client if a parameter is malformed or the search too broad.
 *
 * @param nicknamePattern an ILIKE pattern (`%` and `_` as wildcards) for the nickname, matched ignoring case
 * @param fingerprintPrefix upper case hexadecimal, 4 to 40 characters (40 is an exact match)
 * @param address an exact IPv4 address, or a prefix of whole octets that ends with a dot
 * @param autonomousSystemNumber the number of the autonomous system
 * @param fromMonth the first month to search, like 2024-05
 * @param toMonth the last month to search
 */
data class RelaySearchQuery(
    val nicknamePattern: String? = null,
    val fingerprintPrefix: String? = null,
    val address: String? = null,
    val autonomousSystemNumber: Int? = null,
    val fromMonth: String? = null,
    val toMonth: String? = null,
    val limit: Int = DEFAULT_LIMIT,
    val offset: Int = 0,
) {
    val isAddressPrefix: Boolean get() = address?.endsWith(".") == true

    companion object {
        const val DEFAULT_LIMIT = 50
        const val MAX_LIMIT = 100

        /** No search pages past this many results. Narrow the search down instead. */
        const val MAX_RESULTS = 1000

        const val MIN_FINGERPRINT_PREFIX_LENGTH = 4

        // Tor nicknames are 1 to 19 letters and digits, so the pattern needs no escaping for ILIKE
        private val NICKNAME_PATTERN = Regex("^[A-Za-z0-9*?]{1,40}$")
        private val LITERAL_RUN = Regex("[A-Za-z0-9]{3,}")
        private val FINGERPRINT_PREFIX = Regex("^\\$?[0-9A-Fa-f]{$MIN_FINGERPRINT_PREFIX_LENGTH,40}$")
        private val OCTET = "(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])"
        private val ADDRESS = Regex("^$OCTET(\\.$OCTET){3}$")
        private val ADDRESS_PREFIX = Regex("^$OCTET\\.($OCTET\\.){0,2}$")
        private val AUTONOMOUS_SYSTEM = Regex("^(?:AS|as)?([0-9]{1,10})$")

        @Suppress("LongParameterList")
        fun parse(
            nickname: String? = null,
            fingerprint: String? = null,
            address: String? = null,
            autonomousSystem: String? = null,
            from: String? = null,
            to: String? = null,
            limit: Int? = null,
            offset: Int? = null,
        ): RelaySearchQuery {
            val query = RelaySearchQuery(
                nicknamePattern = nickname?.let(::parseNickname),
                fingerprintPrefix = fingerprint?.let(::parseFingerprint),
                address = address?.let(::parseAddress),
                autonomousSystemNumber = autonomousSystem?.let(::parseAutonomousSystem),
                fromMonth = from?.let { parseMonth(it, "from") },
                toMonth = to?.let { parseMonth(it, "to") },
                limit = limit ?: DEFAULT_LIMIT,
                offset = offset ?: 0,
            )
            with(query) {
                invalidIf(
                    nicknamePattern == null && fingerprintPrefix == null && this.address == null &&
                        autonomousSystemNumber == null,
                    "Search by at least one of nickname, fingerprint, address or as.",
                )
                invalidIf(
                    fromMonth != null && toMonth != null && fromMonth > toMonth,
                    "'from' must not be after 'to'.",
                )
                invalidIf(this.limit !in 1..MAX_LIMIT, "'limit' must be between 1 and $MAX_LIMIT.")
                invalidIf(
                    // Compared without adding, so a huge offset can't overflow past the check
                    this.offset < 0 || this.offset > MAX_RESULTS - this.limit,
                    "'offset' must not be negative, and 'offset' plus 'limit' at most $MAX_RESULTS. " +
                        "Narrow the search down instead.",
                )
            }
            return query
        }

        private fun parseNickname(nickname: String): String {
            invalidIf(
                !NICKNAME_PATTERN.matches(nickname) || nickname.none { it.isLetterOrDigit() },
                "The nickname must be letters and digits, with * for any characters and ? for one character.",
            )
            val hasWildcards = nickname.any { it == '*' || it == '?' }
            // The trigram index can only narrow a pattern down by 3 letters in a row
            invalidIf(
                hasWildcards && !LITERAL_RUN.containsMatchIn(nickname),
                "A nickname with wildcards needs at least 3 letters or digits in a row.",
            )
            return nickname.replace('*', '%').replace('?', '_')
        }

        private fun parseFingerprint(fingerprint: String): String {
            invalidIf(
                !FINGERPRINT_PREFIX.matches(fingerprint),
                "The fingerprint must be $MIN_FINGERPRINT_PREFIX_LENGTH to 40 hexadecimal characters.",
            )
            return fingerprint.removePrefix("$").uppercase()
        }

        private fun parseAddress(address: String): String {
            invalidIf(
                !ADDRESS.matches(address) && !ADDRESS_PREFIX.matches(address),
                "The address must be an IPv4 address like 192.0.2.1, or its first octets with a dot at the end " +
                    "like 192.0.2.",
            )
            return address
        }

        private fun parseAutonomousSystem(autonomousSystem: String): Int {
            val number = AUTONOMOUS_SYSTEM.matchEntire(autonomousSystem)?.groupValues?.get(1)?.toLongOrNull()
            invalidIf(
                number == null || number > Int.MAX_VALUE,
                "The autonomous system must be a number like 24940 or AS24940.",
            )
            return number!!.toInt()
        }

        private fun parseMonth(month: String, name: String): String {
            val yearMonth = try {
                YearMonth.parse(month)
            } catch (_: DateTimeParseException) {
                null
            }
            invalidIf(yearMonth == null || yearMonth.toString() != month, "'$name' must be a month like 2024-05.")
            return month
        }

        private fun invalidIf(condition: Boolean, message: String) {
            if (condition) throw InvalidRelaySearchException(message)
        }
    }
}

class InvalidRelaySearchException(message: String) : IllegalArgumentException(message)
