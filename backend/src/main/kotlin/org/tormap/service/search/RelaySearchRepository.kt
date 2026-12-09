package org.tormap.service.search

import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate
import org.springframework.stereotype.Repository
import org.tormap.adapter.dto.v1.RelaySearchResultV1Dto
import javax.sql.DataSource

/**
 * Searches the relay details of all months. Each condition uses an index (see V7__Add_relay_search_indexes.sql and
 * RelaySearchIndexUsageTest), so a search stays fast on the full history.
 *
 * The SQL is put together only from the constant conditions below. Every value is bound as a parameter, and the values
 * were validated by [RelaySearchQuery.parse] before.
 */
@Repository
class RelaySearchRepository(dataSource: DataSource) {
    companion object {
        /** A search that takes longer is cancelled, so broad searches can not tie up the database */
        const val QUERY_TIMEOUT_SECONDS = 10
    }

    private val jdbc =
        NamedParameterJdbcTemplate(JdbcTemplate(dataSource).apply { queryTimeout = QUERY_TIMEOUT_SECONDS })

    /**
     * Returns up to [RelaySearchQuery.limit] + 1 matching relays after [RelaySearchQuery.offset], so the caller can tell
     * whether there are more
     */
    fun search(query: RelaySearchQuery): List<RelaySearchResultV1Dto> {
        val conditions = mutableListOf<String>()
        val parameters = MapSqlParameterSource()
        query.nicknamePattern?.let {
            conditions += "nickname ILIKE :nickname"
            parameters.addValue("nickname", it)
        }
        query.fingerprintPrefix?.let { prefix ->
            if (prefix.length == FINGERPRINT_LENGTH) {
                conditions += "fingerprint = :fingerprint"
                parameters.addValue("fingerprint", prefix)
            } else {
                conditions += "fingerprint >= :fingerprintFrom"
                parameters.addValue("fingerprintFrom", prefix)
                nextHexPrefix(prefix)?.let {
                    conditions += "fingerprint < :fingerprintTo"
                    parameters.addValue("fingerprintTo", it)
                }
            }
        }
        query.address?.let { address ->
            if (query.isAddressPrefix) {
                // Byte-wise comparison, which the varchar_pattern_ops index answers. "/" follows "." in ASCII.
                conditions += "address ~>=~ :addressFrom AND address ~<~ :addressTo"
                parameters.addValue("addressFrom", address)
                parameters.addValue("addressTo", address.dropLast(1) + "/")
            } else {
                conditions += "address = :address"
                parameters.addValue("address", address)
            }
        }
        query.autonomousSystemNumber?.let {
            conditions += "autonomous_system_number = :autonomousSystemNumber"
            parameters.addValue("autonomousSystemNumber", it)
        }
        query.fromMonth?.let {
            conditions += "month >= :fromMonth"
            parameters.addValue("fromMonth", it)
        }
        query.toMonth?.let {
            conditions += "month <= :toMonth"
            parameters.addValue("toMonth", it)
        }
        parameters.addValue("limit", query.limit + 1)
        parameters.addValue("offset", query.offset)

        // First the page of fingerprints, which only needs the matching rows' fingerprint and month, then the months
        // and latest values of just these relays. Aggregating everything for all matches first takes 3 times as long
        // for broad searches. ARRAY(...) makes the page a parameter of the second scan, so it uses the fingerprint index.
        val where = conditions.joinToString(" AND ")
        val sql = """
            WITH page AS (
                SELECT fingerprint, max(month) AS last_month
                FROM relay_details
                WHERE $where
                GROUP BY fingerprint
                ORDER BY last_month DESC, fingerprint
                LIMIT :limit OFFSET :offset
            ),
            candidates AS MATERIALIZED (
                SELECT fingerprint, month, day, nickname, address, autonomous_system_number, autonomous_system_name
                FROM relay_details
                WHERE fingerprint = ANY (ARRAY(SELECT fingerprint FROM page))
            )
            SELECT fingerprint,
                   array_agg(month ORDER BY month) AS months,
                   (array_agg(nickname ORDER BY month DESC))[1] AS nickname,
                   (array_agg(address ORDER BY month DESC))[1] AS address,
                   (array_agg(autonomous_system_number ORDER BY month DESC))[1] AS autonomous_system_number,
                   (array_agg(autonomous_system_name ORDER BY month DESC))[1] AS autonomous_system_name,
                   (array_agg(day ORDER BY month DESC))[1] AS day
            FROM candidates
            WHERE $where
            GROUP BY fingerprint
            ORDER BY max(month) DESC, fingerprint
        """.trimIndent()

        return jdbc.query(sql, parameters) { result, _ ->
            @Suppress("UNCHECKED_CAST")
            val months = (result.getArray("months").array as Array<String>).map { it.trim() }
            RelaySearchResultV1Dto(
                fingerprint = result.getString("fingerprint"),
                nickname = result.getString("nickname"),
                address = result.getString("address"),
                autonomousSystemNumber = result.getInt("autonomous_system_number").takeUnless { result.wasNull() },
                autonomousSystemName = result.getString("autonomous_system_name"),
                firstMonth = months.first(),
                lastMonth = months.last(),
                day = result.getDate("day").toLocalDate(),
                months = months,
            )
        }
    }
}

private const val FINGERPRINT_LENGTH = 40
private const val HEX_DIGITS = "0123456789ABCDEF"

/**
 * The smallest upper case hexadecimal string of the same length or shorter that is greater than all strings starting
 * with [prefix], like "ABD" for "ABC" and "AC" for "ABF". Null for prefixes of only "F", which have no upper bound.
 */
internal fun nextHexPrefix(prefix: String): String? {
    val trimmed = prefix.trimEnd('F')
    if (trimmed.isEmpty()) return null
    val last = trimmed.last()
    return trimmed.dropLast(1) + HEX_DIGITS[HEX_DIGITS.indexOf(last) + 1]
}
