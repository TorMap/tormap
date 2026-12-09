package org.tormap.service.search

import io.kotest.core.spec.style.StringSpec
import io.kotest.matchers.string.shouldContain
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.test.context.ActiveProfiles
import javax.sql.DataSource

/**
 * Every search criterion must be answered by an index, also in the generic plans that the JDBC driver switches to
 * after a statement ran a few times, where the planner can not look at the values. Sequential scans are disabled
 * here, so the plans show whether an index can be used even on the small test table.
 */
@SpringBootTest
@ActiveProfiles("test")
class RelaySearchIndexUsageTest(private val dataSource: DataSource) :
    StringSpec({
        fun genericPlanOf(condition: String, types: String, values: String): String =
            dataSource.connection.use { connection ->
                connection.autoCommit = false
                try {
                    connection.createStatement().use { statement ->
                        statement.execute("SET LOCAL enable_seqscan = off")
                        statement.execute("SET LOCAL plan_cache_mode = force_generic_plan")
                        statement.execute(
                            "PREPARE search($types) AS SELECT fingerprint FROM relay_details WHERE $condition",
                        )
                        statement.executeQuery("EXPLAIN EXECUTE search($values)").use { result ->
                            generateSequence { if (result.next()) result.getString(1) else null }.joinToString("\n")
                        }
                    }
                } finally {
                    connection.rollback()
                    // Prepared statements belong to the pooled connection, not to the transaction
                    connection.createStatement().use { it.execute("DEALLOCATE ALL") }
                }
            }

        "a nickname pattern uses the trigram index" {
            genericPlanOf("nickname ILIKE $1", "varchar", "'%relay%'") shouldContain "relay_details_nickname_trgm_idx"
        }

        "a fingerprint prefix and the relays of a page use the fingerprint index" {
            genericPlanOf("fingerprint >= $1 AND fingerprint < $2", "varchar, varchar", "'ABCD', 'ABCE'") shouldContain
                "relay_details_fingerprint_idx"
            genericPlanOf("fingerprint = ANY ($1)", "varchar[]", "'{ABCD}'") shouldContain
                "relay_details_fingerprint_idx"
        }

        "an address prefix and an exact address use the pattern index" {
            genericPlanOf(
                "address ~>=~ $1 AND address ~<~ $2",
                "varchar, varchar",
                "'192.0.2.', '192.0.2/'",
            ) shouldContain
                "relay_details_address_pattern_idx"
            genericPlanOf("address = $1", "varchar", "'192.0.2.1'") shouldContain "relay_details_address_pattern_idx"
        }

        "an autonomous system uses its index" {
            genericPlanOf("autonomous_system_number = $1", "int", "24940") shouldContain
                "relay_details_autonomous_system_number_idx"
        }

        "a search without a usable index would scan the table" {
            genericPlanOf("platform = $1", "varchar", "'Tor'") shouldContain "Seq Scan"
        }
    })
