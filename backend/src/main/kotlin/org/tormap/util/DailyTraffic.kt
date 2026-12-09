package org.tormap.util

import org.torproject.descriptor.BandwidthHistory
import java.time.Duration
import java.time.LocalDate
import java.util.BitSet

/**
 * The bytes a relay read and wrote on a day (UTC), summed from the `read-history` and `write-history` lines of its
 * extra-info descriptors.
 */
class DailyRelayTraffic(val day: LocalDate, val fingerprint: String, val readBytes: Long, val writtenBytes: Long)

/**
 * Sums the traffic histories of extra-info descriptors to bytes per relay and day.
 *
 * Relays report the bytes of fixed intervals (15 minutes in old Tor versions, 24 hours since Tor 0.4.x) that end at a
 * time of their own, not at midnight. Each interval counts for the UTC day of its middle, so a 24 hour interval ending
 * at 03:00 counts for the day before. Each descriptor repeats the last days, so the same interval appears in several
 * descriptors: an interval counts once per relay and day, identified by its 15 minute slot in the day. After a restart
 * a relay starts new intervals, which may overlap with the old ones; an interval that would make a day longer than
 * 24 hours is skipped. Intervals far from the descriptor's publication time are skipped too: relays report the last
 * few days only, so they are made up and would add days long before or after the relay existed.
 *
 * Memory: about 150 bytes per relay and day, independent of the number of descriptors or intervals.
 */
class DailyTrafficAggregator {
    private class Direction {
        val slots = BitSet(SLOTS_PER_DAY)
        var coveredSeconds = 0L
        var bytes = 0L

        fun add(slot: Int, intervalSeconds: Long, value: Long) {
            if (slots.get(slot) || coveredSeconds + intervalSeconds > SECONDS_PER_DAY) return
            slots.set(slot)
            coveredSeconds += intervalSeconds
            bytes += value
        }
    }

    private class Entry(val day: LocalDate, val fingerprint: String) {
        val read = Direction()
        val written = Direction()
    }

    private val entries = HashMap<String, Entry>()

    /**
     * Adds the [readHistory] and [writeHistory] of an extra-info descriptor of the relay with [fingerprint], published
     * at [publishedMillis]. Descriptors without a valid fingerprint, histories with an interval longer than a day,
     * intervals outside [MAX_HISTORY_AGE] before to [MAX_CLOCK_SKEW] after the publication and negative values are
     * skipped.
     */
    fun add(
        fingerprint: String?,
        publishedMillis: Long,
        readHistory: BandwidthHistory?,
        writeHistory: BandwidthHistory?,
    ) {
        if (fingerprint == null || !FINGERPRINT.matches(fingerprint)) return
        val normalizedFingerprint = fingerprint.uppercase()
        readHistory?.let { add(normalizedFingerprint, publishedMillis, it) { entry -> entry.read } }
        writeHistory?.let { add(normalizedFingerprint, publishedMillis, it) { entry -> entry.written } }
    }

    private fun add(
        fingerprint: String,
        publishedMillis: Long,
        history: BandwidthHistory,
        direction: (Entry) -> Direction,
    ) {
        val intervalSeconds = history.intervalLength
        if (intervalSeconds <= 0 || intervalSeconds > SECONDS_PER_DAY) return
        val earliestEndMillis = publishedMillis - MAX_HISTORY_AGE.toMillis()
        val latestEndMillis = publishedMillis + MAX_CLOCK_SKEW.toMillis()
        history.bandwidthValues.forEach { (endMillis, value) ->
            if (endMillis < earliestEndMillis || endMillis > latestEndMillis) return@forEach
            // More than a relay can move, e.g. Long.MAX_VALUE: it would overflow the sum of the day
            if (value < 0 || value > MAX_BYTES_PER_SECOND * intervalSeconds) return@forEach
            val middleSecond = Math.floorDiv(endMillis, 1000L) - intervalSeconds / 2
            val day = LocalDate.ofEpochDay(Math.floorDiv(middleSecond, SECONDS_PER_DAY))
            val slot = (Math.floorMod(middleSecond, SECONDS_PER_DAY) / SLOT_SECONDS).toInt()
            val entry = entries.getOrPut("$day$fingerprint") { Entry(day, fingerprint) }
            direction(entry).add(slot, intervalSeconds, value)
        }
    }

    /** The traffic per relay and day added so far, ordered by day and fingerprint */
    fun result(): List<DailyRelayTraffic> = entries.values
        .map { DailyRelayTraffic(it.day, it.fingerprint, it.read.bytes, it.written.bytes) }
        .sortedWith(compareBy({ it.day }, { it.fingerprint }))

    companion object {
        const val SECONDS_PER_DAY = 86_400L

        /** Relays report the last 5 to 6 days (24 hour intervals) or the last day (15 minute intervals of old versions) */
        val MAX_HISTORY_AGE: Duration = Duration.ofDays(14)

        /** A history ends before its descriptor is published; this only allows for rounding */
        val MAX_CLOCK_SKEW: Duration = Duration.ofHours(1)

        /** 1 Tbit/s, far above any relay. A day of it (about 10^16 bytes) still fits a Long many times over. */
        const val MAX_BYTES_PER_SECOND = 125_000_000_000L
        private const val SLOT_SECONDS = 900L
        private const val SLOTS_PER_DAY = (SECONDS_PER_DAY / SLOT_SECONDS).toInt()

        private val FINGERPRINT = Regex("^[0-9A-Fa-f]{40}$")
    }
}
