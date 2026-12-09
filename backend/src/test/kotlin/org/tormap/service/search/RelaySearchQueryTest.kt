package org.tormap.service.search

import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.StringSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain

class RelaySearchQueryTest :
    StringSpec({
        fun invalid(block: () -> Unit) = shouldThrow<InvalidRelaySearchException>(block).message!!

        "turns nickname wildcards into ILIKE wildcards" {
            RelaySearchQuery.parse(nickname = "MyRelay").nicknamePattern shouldBe "MyRelay"
            RelaySearchQuery.parse(nickname = "*relay*").nicknamePattern shouldBe "%relay%"
            RelaySearchQuery.parse(nickname = "relay?").nicknamePattern shouldBe "relay_"
            RelaySearchQuery.parse(nickname = "a").nicknamePattern shouldBe "a"
        }

        "rejects nicknames with other characters, and wildcards without 3 letters in a row" {
            invalid { RelaySearchQuery.parse(nickname = "my relay") } shouldContain "letters and digits"
            invalid { RelaySearchQuery.parse(nickname = "relay%") } shouldContain "letters and digits"
            invalid { RelaySearchQuery.parse(nickname = "re_lay") } shouldContain "letters and digits"
            invalid { RelaySearchQuery.parse(nickname = "***") } shouldContain "letters and digits"
            invalid { RelaySearchQuery.parse(nickname = "") } shouldContain "letters and digits"
            invalid { RelaySearchQuery.parse(nickname = "ab*") } shouldContain "3 letters or digits in a row"
            invalid { RelaySearchQuery.parse(nickname = "a*b*c") } shouldContain "3 letters or digits in a row"
        }

        "accepts fingerprints and prefixes of at least 4 characters, upper case and without $" {
            RelaySearchQuery.parse(fingerprint = "\$abcd").fingerprintPrefix shouldBe "ABCD"
            RelaySearchQuery.parse(fingerprint = "a".repeat(40)).fingerprintPrefix shouldBe "A".repeat(40)
            invalid { RelaySearchQuery.parse(fingerprint = "abc") } shouldContain "4 to 40"
            invalid { RelaySearchQuery.parse(fingerprint = "a".repeat(41)) } shouldContain "4 to 40"
            invalid { RelaySearchQuery.parse(fingerprint = "abcg") } shouldContain "4 to 40"
        }

        "accepts IPv4 addresses and prefixes of whole octets" {
            RelaySearchQuery.parse(address = "192.0.2.1").run {
                address shouldBe "192.0.2.1"
                isAddressPrefix shouldBe false
            }
            RelaySearchQuery.parse(address = "192.0.").run {
                address shouldBe "192.0."
                isAddressPrefix shouldBe true
            }
            listOf("192.0", "192.0.2.1.", "256.0.0.1", "01.2.3.4", "::1", "192.0.2.0/24", "").forEach {
                invalid { RelaySearchQuery.parse(address = it) } shouldContain "IPv4"
            }
        }

        "accepts autonomous system numbers with or without AS" {
            RelaySearchQuery.parse(autonomousSystem = "24940").autonomousSystemNumber shouldBe 24940
            RelaySearchQuery.parse(autonomousSystem = "AS24940").autonomousSystemNumber shouldBe 24940
            listOf("ASX", "-1", "99999999999", "4294967295").forEach {
                invalid { RelaySearchQuery.parse(autonomousSystem = it) } shouldContain "autonomous system"
            }
        }

        "needs at least one criterion besides the months" {
            invalid { RelaySearchQuery.parse() } shouldContain "at least one"
            invalid { RelaySearchQuery.parse(from = "2024-01", to = "2024-02") } shouldContain "at least one"
        }

        "checks the months" {
            RelaySearchQuery.parse(nickname = "relay", from = "2024-01", to = "2024-01").run {
                fromMonth shouldBe "2024-01"
                toMonth shouldBe "2024-01"
            }
            invalid { RelaySearchQuery.parse(nickname = "relay", from = "2024-1") } shouldContain "'from'"
            invalid { RelaySearchQuery.parse(nickname = "relay", to = "-5000-01") } shouldContain "'to'"
            invalid { RelaySearchQuery.parse(nickname = "relay", to = "+2024-01") } shouldContain "'to'"
            invalid { RelaySearchQuery.parse(nickname = "relay", from = "2024-02", to = "2024-01") } shouldContain
                "after"
        }

        "limits the page size and how far a search can page" {
            RelaySearchQuery.parse(nickname = "relay").run {
                limit shouldBe RelaySearchQuery.DEFAULT_LIMIT
                offset shouldBe 0
            }
            RelaySearchQuery.parse(nickname = "relay", limit = 100, offset = 900).offset shouldBe 900
            invalid { RelaySearchQuery.parse(nickname = "relay", limit = 0) } shouldContain "'limit'"
            invalid { RelaySearchQuery.parse(nickname = "relay", limit = 101) } shouldContain "'limit'"
            invalid { RelaySearchQuery.parse(nickname = "relay", offset = -1) } shouldContain "'offset'"
            invalid { RelaySearchQuery.parse(nickname = "relay", limit = 50, offset = 951) } shouldContain "'offset'"
            // offset + limit would overflow to a negative number
            val hugeOffset = Int.MAX_VALUE - 1
            invalid { RelaySearchQuery.parse(nickname = "relay", offset = hugeOffset) } shouldContain "'offset'"
        }

        "computes the upper bound of a fingerprint prefix" {
            nextHexPrefix("ABC") shouldBe "ABD"
            nextHexPrefix("AB9") shouldBe "ABA"
            nextHexPrefix("ABF") shouldBe "AC"
            nextHexPrefix("AFFF") shouldBe "B"
            nextHexPrefix("FFFF") shouldBe null
        }
    })
