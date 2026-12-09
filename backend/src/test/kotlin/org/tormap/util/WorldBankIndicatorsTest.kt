package org.tormap.util

import io.kotest.core.spec.style.StringSpec
import io.kotest.matchers.shouldBe

class WorldBankIndicatorsTest :
    StringSpec({
        fun describe(indicators: WorldBankIndicators, year: Int) = indicators.forYear(year).map {
            "${it.country} ${it.population}/${it.populationYear} ${it.internetUsersPercent}/${it.internetUsersYear}"
        }

        val indicators = WorldBankIndicators.parse(
            sequenceOf(
                "country,year,population,internet_users_percent",
                "DE,2021,83196078,91.43",
                "DE,2022,83797985,91.63",
                "DE,2023,84482267,",
                "KP,2022,26069416,",
                "TV,2020,,35.2",
            ),
        )

        "uses the values of the requested year" {
            describe(indicators, 2022) shouldBe listOf(
                "DE 83797985/2022 91.63/2022",
                "KP 26069416/2022 null/null",
                "TV null/null 35.2/2020",
            )
        }

        "falls back to the latest earlier year per country and value" {
            describe(indicators, 2026) shouldBe listOf(
                "DE 84482267/2023 91.63/2022",
                "KP 26069416/2022 null/null",
                "TV null/null 35.2/2020",
            )
        }

        "leaves out countries without any value up to the year" {
            describe(indicators, 2020) shouldBe listOf("TV null/null 35.2/2020")
            describe(indicators, 2007) shouldBe emptyList()
        }

        "counts the countries with at least one value" {
            indicators.countryCount shouldBe 3
            indicators.invalidLineCount shouldBe 0
        }

        "skips invalid lines and values" {
            val parsed = WorldBankIndicators.parse(
                sequenceOf(
                    "country,year,population,internet_users_percent",
                    "",
                    "de,2022,83797985,91.63",
                    "DEU,2022,83797985,91.63",
                    "DE,22,83797985,91.63",
                    "DE,2022,-5,91.63",
                    "DE,2022,0,91.63",
                    "DE,2022,83797985,100.5",
                    "DE,2022,83797985,NaN",
                    "DE,2022,lots,91.63",
                    "DE,2022,83797985",
                    "DE,2022,83797985,91.63,1",
                    "AT,2022,9041851,94.3",
                ),
            )
            parsed.invalidLineCount shouldBe 10
            describe(parsed, 2022) shouldBe listOf("AT 9041851/2022 94.3/2022")
        }
    })
