package org.tormap.util

import io.kotest.core.spec.style.StringSpec
import io.kotest.matchers.shouldBe
import java.time.LocalDate
import java.time.YearMonth

class CanonicalDatesTest :
    StringSpec({
        "canonical days and months are parsed" {
            CanonicalDates.parseDay("2024-05-01") shouldBe LocalDate.of(2024, 5, 1)
            CanonicalDates.parseDay("2024-02-29") shouldBe LocalDate.of(2024, 2, 29)
            CanonicalDates.parseMonth("2024-05") shouldBe YearMonth.of(2024, 5)
        }

        "malformed, padded and out of range days are rejected" {
            listOf(
                "",
                "abc",
                "2024-13-01",
                "2023-02-29",
                "2024-5-1",
                "20240501",
                "+0002024-05-01",
                "0999-12-31",
                "-5000-01-01",
                "+999999999-12-31",
                "2024-05-01 ",
                "２０２４-05-01",
            ).forEach { CanonicalDates.parseDay(it) shouldBe null }
        }

        "malformed, padded and out of range months are rejected" {
            listOf("", "2024-13", "2024-00", "2024-5", "+002024-05", "-5000-01", "+999999999-12", "2024-05-01")
                .forEach { CanonicalDates.parseMonth(it) shouldBe null }
        }

        "only four digit years are supported" {
            CanonicalDates.isSupported(LocalDate.of(1000, 1, 1)) shouldBe true
            CanonicalDates.isSupported(LocalDate.of(9999, 12, 31)) shouldBe true
            CanonicalDates.isSupported(LocalDate.of(-5000, 1, 1)) shouldBe false
            CanonicalDates.isSupported(LocalDate.MAX) shouldBe false
        }
    })
