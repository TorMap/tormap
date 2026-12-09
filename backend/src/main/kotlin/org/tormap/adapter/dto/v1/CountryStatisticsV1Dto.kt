@file:Suppress("unused")

package org.tormap.adapter.dto.v1

/**
 * Population and internet users of a country in the public API v1, from the World Bank. Field names and types are part
 * of the API contract (see api/openapi-v1.json).
 *
 * @param country the ISO 3166-1 alpha-2 code in upper case
 * @param population the total population, null if the World Bank has no value up to the requested year
 * @param populationYear the year of [population], the requested year or the latest earlier one with a value
 * @param internetUsersPercent the share of the population using the internet (0 to 100), null if unknown
 * @param internetUsersYear the year of [internetUsersPercent]
 */
class CountryStatisticsV1Dto(
    val country: String,
    val population: Long?,
    val populationYear: Int?,
    val internetUsersPercent: Double?,
    val internetUsersYear: Int?,
)
