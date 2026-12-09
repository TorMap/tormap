package org.tormap.service

import org.springframework.stereotype.Service
import org.tormap.adapter.dto.v1.CountryStatisticsV1Dto
import org.tormap.util.WorldBankIndicators
import org.tormap.util.logger

/**
 * Population and internet users per country from the World Bank, read from the release that the build downloaded
 * (see `worldBankDataVersion` in gradle.properties).
 */
@Service
class CountryStatisticsService {
    private val logger = logger()

    private val indicators: WorldBankIndicators = run {
        val stream = requireNotNull(javaClass.getResourceAsStream(RESOURCE)) { "Missing resource $RESOURCE" }
        val indicators = stream.bufferedReader().useLines { lines ->
            WorldBankIndicators.parse(lines)
        }
        if (indicators.invalidLineCount > 0) {
            logger.warn("Skipped {} invalid lines of {}", indicators.invalidLineCount, RESOURCE)
        }
        logger.info("Loaded population and internet users of {} countries", indicators.countryCount)
        indicators
    }

    /** The values of every country for the year of a day, see [WorldBankIndicators.forYear] */
    fun forYear(year: Int): List<CountryStatisticsV1Dto> = indicators.forYear(year)

    private companion object {
        const val RESOURCE = "/world-bank/indicators.csv"
    }
}
