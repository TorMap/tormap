package org.tormap.database.repository

import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository
import java.sql.Date
import java.time.LocalDate

/**
 * Reads and writes the `consensus_bandwidth_weights` table: the `bandwidth-weights` of the first consensus of each day.
 */
@Repository
class ConsensusBandwidthWeightsRepository(private val jdbcTemplate: JdbcTemplate) {
    /** The weights of [day], e.g. `Wgg -> 5869`, or null if the consensuses of the day had none */
    fun findByDay(day: LocalDate): Map<String, Int>? = jdbcTemplate.query(
        "SELECT weights FROM consensus_bandwidth_weights WHERE day = ?",
        { resultSet, _ -> parseWeights(resultSet.getString("weights")) },
        Date.valueOf(day),
    ).firstOrNull()

    /** Stores the [weights] of [day], unless the day has weights already (those of an earlier consensus are kept) */
    fun insertIfAbsent(day: LocalDate, weights: Map<String, Int>) {
        if (weights.isEmpty()) return
        jdbcTemplate.update(
            "INSERT INTO consensus_bandwidth_weights (day, weights) VALUES (?, ?) ON CONFLICT (day) DO NOTHING",
            Date.valueOf(day),
            formatWeights(weights),
        )
    }

    companion object {
        fun formatWeights(weights: Map<String, Int>) =
            weights.toSortedMap().entries.joinToString(" ") { "${it.key}=${it.value}" }

        fun parseWeights(text: String): Map<String, Int> = text.split(' ')
            .mapNotNull { entry ->
                val parts = entry.split('=', limit = 2)
                val value = parts.getOrNull(1)?.toIntOrNull() ?: return@mapNotNull null
                parts[0] to value
            }
            .toMap(sortedMapOf())
    }
}
