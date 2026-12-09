package org.tormap.util

import java.time.LocalDate
import java.time.YearMonth
import java.time.format.DateTimeParseException

/**
 * Strict parsing of untrusted days and months (path and query values). Only the canonical form with a four digit year
 * from 1000 on is accepted. Padded years like +0002024 would parse to the same date but create more cache keys, and
 * years like -5000 or +999999999 print canonically but are out of PostgreSQL's date range, so a query with them fails
 * with a server error instead of a client error.
 */
object CanonicalDates {
    private val DAY = Regex("""[1-9]\d{3}-\d{2}-\d{2}""")
    private val MONTH = Regex("""[1-9]\d{3}-\d{2}""")

    /** Returns the day of a value like 2024-05-01, or null if it is malformed or not a real date. */
    fun parseDay(value: String): LocalDate? {
        if (!DAY.matches(value)) return null
        return try {
            LocalDate.parse(value)
        } catch (_: DateTimeParseException) {
            null
        }
    }

    /** Whether the day's year is in the range that [parseDay] accepts. */
    fun isSupported(day: LocalDate) = day.year in 1000..9999

    /** Returns the month of a value like 2024-05, or null if it is malformed. */
    fun parseMonth(value: String): YearMonth? {
        if (!MONTH.matches(value)) return null
        return try {
            YearMonth.parse(value)
        } catch (_: DateTimeParseException) {
            null
        }
    }
}
