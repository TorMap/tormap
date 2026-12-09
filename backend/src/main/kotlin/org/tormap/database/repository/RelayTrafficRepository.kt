package org.tormap.database.repository

import org.springframework.jdbc.core.BatchPreparedStatementSetter
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository
import org.tormap.util.DailyRelayTraffic
import java.sql.Date
import java.sql.PreparedStatement
import java.time.LocalDate

/**
 * Reads and writes the `relay_traffic` table, the bytes each relay read and wrote per day. It is imported in bulk from
 * extra-info descriptors, so plain SQL is used instead of entities.
 */
@Repository
class RelayTrafficRepository(private val jdbcTemplate: JdbcTemplate) {
    /** The traffic of all relays on [day], ordered by fingerprint */
    fun findAllByDay(day: LocalDate): List<DailyRelayTraffic> = jdbcTemplate.query(
        "SELECT day, fingerprint, read_bytes, written_bytes FROM relay_traffic WHERE day = ? ORDER BY fingerprint",
        { resultSet, _ -> resultSet.toTraffic() },
        Date.valueOf(day),
    )

    /** The traffic of the relay with [fingerprint] on the days from [from] to [to], ordered by day */
    fun findAllByFingerprint(fingerprint: String, from: LocalDate, to: LocalDate): List<DailyRelayTraffic> =
        jdbcTemplate.query(
            "SELECT day, fingerprint, read_bytes, written_bytes FROM relay_traffic " +
                "WHERE day BETWEEN ? AND ? AND fingerprint = ? ORDER BY day",
            { resultSet, _ -> resultSet.toTraffic() },
            Date.valueOf(from),
            Date.valueOf(to),
            fingerprint,
        )

    /**
     * Inserts the rows. A relay and day that exists keeps the larger values: a later file may hold more intervals of a
     * day than an earlier one, but never fewer bytes for the same intervals.
     */
    fun upsertAll(rows: List<DailyRelayTraffic>) {
        rows.chunked(BATCH_SIZE).forEach { batch ->
            jdbcTemplate.batchUpdate(
                "INSERT INTO relay_traffic (day, fingerprint, read_bytes, written_bytes) VALUES (?, ?, ?, ?) " +
                    "ON CONFLICT (day, fingerprint) DO UPDATE SET " +
                    "read_bytes = GREATEST(relay_traffic.read_bytes, EXCLUDED.read_bytes), " +
                    "written_bytes = GREATEST(relay_traffic.written_bytes, EXCLUDED.written_bytes)",
                object : BatchPreparedStatementSetter {
                    override fun getBatchSize() = batch.size

                    override fun setValues(statement: PreparedStatement, index: Int) {
                        val row = batch[index]
                        statement.setDate(1, Date.valueOf(row.day))
                        statement.setString(2, row.fingerprint)
                        statement.setLong(3, row.readBytes)
                        statement.setLong(4, row.writtenBytes)
                    }
                },
            )
        }
    }

    private fun java.sql.ResultSet.toTraffic() = DailyRelayTraffic(
        day = getDate("day").toLocalDate(),
        fingerprint = getString("fingerprint"),
        readBytes = getLong("read_bytes"),
        writtenBytes = getLong("written_bytes"),
    )

    companion object {
        private const val BATCH_SIZE = 5_000
    }
}
