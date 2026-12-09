package org.tormap.util

import org.tormap.adapter.dto.v1.CountryStatisticsV1Dto
import java.util.TreeMap

/**
 * Population and internet users per country and year, as published in the World Bank releases of
 * TorMap/ip-lookup-data (`country,year,population,internet_users_percent`, empty values are unknown).
 *
 * The file is checked against its release checksum by the build, but still parsed leniently: invalid lines and values
 * are skipped instead of failing the startup.
 */
class WorldBankIndicators private constructor(
    private val populations: Map<String, TreeMap<Int, Long>>,
    private val internetUsersPercents: Map<String, TreeMap<Int, Double>>,
    /** The number of lines that were neither the header nor a valid row, and so were skipped */
    val invalidLineCount: Int,
) {
    /** The number of countries with at least one value */
    val countryCount: Int get() = (populations.keys + internetUsersPercents.keys).size

    /**
     * Returns the values of every country for [year]. A country without a value for [year] gets the latest earlier
     * one, because the World Bank publishes with a delay of one or two years and has gaps. Countries without any value
     * up to [year] are left out. Ordered by country code.
     */
    fun forYear(year: Int): List<CountryStatisticsV1Dto> = (populations.keys + internetUsersPercents.keys)
        .sorted()
        .mapNotNull { country ->
            val population = populations[country]?.floorEntry(year)
            val internetUsers = internetUsersPercents[country]?.floorEntry(year)
            if (population == null && internetUsers == null) return@mapNotNull null
            CountryStatisticsV1Dto(
                country = country,
                population = population?.value,
                populationYear = population?.key,
                internetUsersPercent = internetUsers?.value,
                internetUsersYear = internetUsers?.key,
            )
        }

    companion object {
        private val countryPattern = Regex("^[A-Z]{2}$")
        private val yearRange = 1960..2200
        private const val MAX_POPULATION = 10_000_000_000L

        /**
         * Parses the CSV lines, including the header. Invalid lines are skipped and counted in [invalidLineCount].
         */
        fun parse(lines: Sequence<String>): WorldBankIndicators {
            var invalidLines = 0
            val populations = mutableMapOf<String, TreeMap<Int, Long>>()
            val internetUsersPercents = mutableMapOf<String, TreeMap<Int, Double>>()
            lines.filter { it.isNotBlank() && !it.startsWith("country,") }.forEach { line ->
                val columns = line.trim().split(',')
                val country = columns.getOrNull(0)
                val year = columns.getOrNull(1)?.toIntOrNull()
                val population = columns.getOrNull(2)?.takeIf { it.isNotEmpty() }?.toLongOrNull()
                val internetUsers = columns.getOrNull(3)?.takeIf { it.isNotEmpty() }?.toDoubleOrNull()
                val valid = columns.size == 4 &&
                    country != null &&
                    countryPattern.matches(country) &&
                    year != null &&
                    year in yearRange &&
                    (columns[2].isEmpty() || (population != null && population in 1..MAX_POPULATION)) &&
                    (columns[3].isEmpty() || (internetUsers != null && internetUsers in 0.0..100.0))
                if (!valid) {
                    invalidLines++
                    return@forEach
                }
                population?.let { populations.getOrPut(country) { TreeMap() }[year] = it }
                internetUsers?.let { internetUsersPercents.getOrPut(country) { TreeMap() }[year] = it }
            }
            return WorldBankIndicators(populations, internetUsersPercents, invalidLines)
        }
    }
}
