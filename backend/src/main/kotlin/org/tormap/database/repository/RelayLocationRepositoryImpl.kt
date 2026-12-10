package org.tormap.database.repository

import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.transaction.annotation.Transactional
import org.tormap.adapter.dto.DailyRelayCountDto
import org.tormap.adapter.dto.RelayLocationDto
import org.tormap.adapter.dto.v1.RelayV1Dto
import java.math.BigDecimal
import java.time.LocalDate

/**
 * Relays at a rounded location with a type on a day, see [RelayLocationRepositoryImpl.findTimelineLocations]
 */
interface TimelineLocation {
    val latitude: BigDecimal
    val longitude: BigDecimal

    /** 0 other, 1 guard, 2 exit */
    val type: Int
    val day: LocalDate
}

/**
 * A relay at a location with a type, and the days of a month it was there, see [RelayLocationRepositoryImpl.findTimelineEntries]
 */
interface TimelineEntry {
    val latitude: BigDecimal
    val longitude: BigDecimal

    /** 0 other, 1 guard, 2 exit, like [org.tormap.adapter.dto.v1.TimelineMonthV1Dto.types] */
    val type: Int

    /** Bit n is set if the relay was in a consensus on day n + 1 of the month */
    val days: Int
}

/**
 * Repository to interact with DB
 */
interface RelayLocationRepositoryImpl : RelayLocationRepository {
    @Query("SELECT DISTINCT day FROM RelayLocation ORDER BY day")
    fun findDistinctDays(): Set<LocalDate>

    @Query(
        "SELECT new org.tormap.adapter.dto.RelayLocationDto(g.latitude, g.longitude, g.countryCode, g.flags, n.id, " +
            "n.familyId, n.nickname, g.consensusWeight, n.autonomousSystemNumber) FROM RelayLocation g " +
            "LEFT JOIN FETCH RelayDetails n " +
            "ON g.fingerprint = n.fingerprint " +
            "AND function('TO_CHAR', g.day, 'YYYY-MM') = n.month " +
            "WHERE g.day = :day",
    )
    fun findAllUsingDay(day: LocalDate): List<RelayLocationDto>

    @Query(
        "SELECT new org.tormap.adapter.dto.v1.RelayV1Dto(g.fingerprint, n.nickname, g.countryCode, g.latitude, " +
            "g.longitude, g.flags, g.consensusWeight, n.autonomousSystemNumber, n.familyId, n.bandwidthObserved) " +
            "FROM RelayLocation g " +
            "LEFT JOIN FETCH RelayDetails n " +
            "ON g.fingerprint = n.fingerprint " +
            "AND function('TO_CHAR', g.day, 'YYYY-MM') = n.month " +
            "WHERE g.day = :day " +
            // A stable order keeps the ETag of a day the same when the cache is filled again
            "ORDER BY g.fingerprint",
    )
    fun findAllV1UsingDay(day: LocalDate): List<RelayV1Dto>

    /**
     * Flags are stored as comma separated enum ordinals, e.g. "3, 5, 7". The literals below are the ordinals of
     * [org.tormap.database.entity.TorRelayFlag.Exit] (5) and [org.tormap.database.entity.TorRelayFlag.Guard] (7),
     * which is verified by a test.
     */
    @Query(
        "SELECT new org.tormap.adapter.dto.DailyRelayCountDto(" +
            "g.day, " +
            "count(g), " +
            "sum(case when concat(', ', g.flags, ', ') like '%, 5, %' then 1 else 0 end), " +
            "sum(case when concat(', ', g.flags, ', ') like '%, 5, %' then 0 " +
            "when concat(', ', g.flags, ', ') like '%, 7, %' then 1 else 0 end)) " +
            "FROM RelayLocation g GROUP BY g.day ORDER BY g.day",
    )
    fun findDailyRelayCounts(): List<DailyRelayCountDto>

    /**
     * One entry per relay, rounded location and type between [from] (inclusive) and [to] (exclusive), which must be
     * within one month. Flags are matched like in [findDailyRelayCounts]: 5 is Exit, 7 is Guard. Ordered by
     * fingerprint, so the response stays the same when the cache is filled again.
     */
    @Query(
        nativeQuery = true,
        value = "SELECT latitude, longitude, type, CAST(bit_or(day_bit) AS integer) AS days FROM (" +
            "SELECT fingerprint, round(latitude, 2) AS latitude, round(longitude, 2) AS longitude, " +
            "CASE WHEN concat(', ', flags, ', ') LIKE '%, 5, %' THEN 2 " +
            "WHEN concat(', ', flags, ', ') LIKE '%, 7, %' THEN 1 ELSE 0 END AS type, " +
            "CAST(1 AS bigint) << (CAST(extract(DAY FROM day) AS integer) - 1) AS day_bit " +
            "FROM relay_location WHERE day >= :from AND day < :to" +
            ") AS t GROUP BY fingerprint, latitude, longitude, type ORDER BY fingerprint, latitude, longitude, type",
    )
    fun findTimelineEntries(from: LocalDate, to: LocalDate): List<TimelineEntry>

    /**
     * The rounded locations and types of relays on each of [days]. Relays at the same rounded location with the same
     * type are merged. Flags are matched like in [findDailyRelayCounts].
     */
    @Query(
        nativeQuery = true,
        value = "SELECT latitude, longitude, type, day FROM (" +
            "SELECT day, round(latitude, 2) AS latitude, round(longitude, 2) AS longitude, " +
            "CASE WHEN concat(', ', flags, ', ') LIKE '%, 5, %' THEN 2 " +
            "WHEN concat(', ', flags, ', ') LIKE '%, 7, %' THEN 1 ELSE 0 END AS type " +
            "FROM relay_location WHERE day IN (:days)" +
            ") AS t GROUP BY latitude, longitude, type, day ORDER BY latitude, longitude, type, day",
    )
    fun findTimelineLocations(days: Collection<LocalDate>): List<TimelineLocation>

    @Query("SELECT DISTINCT fingerprint FROM RelayLocation WHERE day = :day")
    fun findDistinctFingerprintsByDay(day: LocalDate): Set<String>

    @Query("SELECT DISTINCT fingerprint FROM RelayLocation WHERE day = :day AND consensusWeight IS NULL")
    fun findDistinctFingerprintsWithoutConsensusWeightByDay(day: LocalDate): Set<String>

    /**
     * Fills in the weights of relay locations of [day] that do not have any yet. Existing weights are kept.
     * The three lists are parallel and comma separated, a guard weight of -1 stands for "unknown".
     * @return the number of updated relay locations
     */
    @Transactional
    @Modifying
    @Query(
        nativeQuery = true,
        value = "UPDATE relay_location r " +
            "SET consensus_weight = v.consensus_weight, guard_weight = NULLIF(v.guard_weight, -1) " +
            "FROM unnest(" +
            "string_to_array(:fingerprints, ','), " +
            "CAST(string_to_array(:consensusWeights, ',') AS bigint[]), " +
            "CAST(string_to_array(:guardWeights, ',') AS bigint[])" +
            ") AS v(fingerprint, consensus_weight, guard_weight) " +
            "WHERE r.day = :day AND r.fingerprint = v.fingerprint AND r.consensus_weight IS NULL",
    )
    fun fillMissingConsensusWeights(
        day: LocalDate,
        fingerprints: String,
        consensusWeights: String,
        guardWeights: String,
    ): Int
}
