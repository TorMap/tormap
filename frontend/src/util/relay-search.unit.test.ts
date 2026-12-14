import {describe, expect, it} from "vitest";

import {
    allDatesSearchPath,
    canLoadMoreAllDates,
    dayOfSearchResult,
    guessAllDatesSearchCriterion,
    matchRelay,
    parseRelaySearch,
    searchesAutonomousSystemNames,
    SearchableRelay,
} from "./relay-search";

const relay: SearchableRelay = {
    nickname: "MyRelay",
    fingerprint: "ABCDEF0123456789ABCDEF0123456789ABCDEF01",
    country: "DE",
    asNumber: 24940,
}
const names = new Map([[24940, "Hetzner Online GmbH"]])

const match = (search: string, target: SearchableRelay = relay) => matchRelay(target, parseRelaySearch(search), names)

describe("matchRelay", () => {
    it("matches every relay by its nickname when the search is empty", () => {
        expect(match("")).toEqual({field: "nickname"})
        expect(match("   ")).toEqual({field: "nickname"})
    })

    it("matches any part of the nickname, ignoring case", () => {
        expect(match("relay")).toEqual({field: "nickname"})
        expect(match(" MYREL ")).toEqual({field: "nickname"})
    })

    it("matches the whole fingerprint, as before, and a prefix of at least 4 characters", () => {
        expect(match(relay.fingerprint.toLowerCase())).toEqual({field: "fingerprint", description: relay.fingerprint})
        expect(match("abcd")).toEqual({field: "fingerprint", description: relay.fingerprint})
        expect(match("$ABCDEF01")).toEqual({field: "fingerprint", description: relay.fingerprint})
        expect(match("abc")).toBeUndefined()
        expect(match("bcde")).toBeUndefined()
    })

    it("matches the number of the autonomous system, with or without AS", () => {
        const expected = {field: "autonomousSystem", description: "AS24940 Hetzner Online GmbH"}
        expect(match("24940")).toEqual(expected)
        expect(match("AS24940")).toEqual(expected)
        expect(match("as 24940")).toEqual(expected)
        expect(match("2494")).toBeUndefined()
    })

    it("matches a part of the autonomous system's name once it has 3 characters", () => {
        expect(match("hetz")).toEqual({field: "autonomousSystem", description: "AS24940 Hetzner Online GmbH"})
        expect(match("online gmbh")).toEqual({field: "autonomousSystem", description: "AS24940 Hetzner Online GmbH"})
        expect(match("he")).toBeUndefined()
    })

    it("matches the number but not the name while the names are unknown", () => {
        expect(matchRelay(relay, parseRelaySearch("hetz"))).toBeUndefined()
        expect(matchRelay(relay, parseRelaySearch("24940"))).toEqual({field: "autonomousSystem", description: "AS24940"})
    })

    it("does not match an autonomous system for relays without one", () => {
        expect(match("24940", {...relay, asNumber: null})).toBeUndefined()
    })

    it("matches the country code and a part of the country's name", () => {
        expect(match("de")).toEqual({field: "country", description: "Germany"})
        expect(match("germ")).toEqual({field: "country", description: "Germany"})
        expect(match("many")).toEqual({field: "country", description: "Germany"})
        expect(match("d")).toBeUndefined()
        expect(match("fr")).toBeUndefined()
    })

    it("reports the nickname first when several fields match", () => {
        expect(match("abcd", {...relay, nickname: "abcdRelay"})).toEqual({field: "nickname"})
        expect(match("germ", {...relay, nickname: "germany1"})).toEqual({field: "nickname"})
    })

    it("does not match unrelated searches", () => {
        expect(match("zzz")).toBeUndefined()
    })
})

describe("searchesAutonomousSystemNames", () => {
    it("is only true for searches that can match a name", () => {
        expect(searchesAutonomousSystemNames(parseRelaySearch("hetzner"))).toBe(true)
        expect(searchesAutonomousSystemNames(parseRelaySearch("he"))).toBe(false)
        expect(searchesAutonomousSystemNames(parseRelaySearch("AS24940"))).toBe(false)
    })
})

describe("guessAllDatesSearchCriterion", () => {
    it("recognizes addresses, autonomous systems, fingerprints and else nicknames", () => {
        expect(guessAllDatesSearchCriterion("192.0.2.1")).toBe("address")
        expect(guessAllDatesSearchCriterion(" 192.0. ")).toBe("address")
        expect(guessAllDatesSearchCriterion("AS24940")).toBe("as")
        expect(guessAllDatesSearchCriterion("24940")).toBe("as")
        expect(guessAllDatesSearchCriterion("A1B2C3D4")).toBe("fingerprint")
        expect(guessAllDatesSearchCriterion("$" + "A".repeat(40))).toBe("fingerprint")
        expect(guessAllDatesSearchCriterion("cafe")).toBe("nickname")
        expect(guessAllDatesSearchCriterion("deadbeef")).toBe("nickname")
        expect(guessAllDatesSearchCriterion("192.0")).toBe("nickname")
        expect(guessAllDatesSearchCriterion("MyRelay")).toBe("nickname")
    })
})

describe("allDatesSearchPath", () => {
    it("searches any part of a nickname of 3 or more characters", () => {
        expect(allDatesSearchPath("nickname", " relay ")).toBe("/v1/search/relays?nickname=*relay*&limit=50&offset=0")
        expect(allDatesSearchPath("nickname", "ab")).toBe("/v1/search/relays?nickname=ab&limit=50&offset=0")
        expect(allDatesSearchPath("nickname", "re?ay*")).toBe("/v1/search/relays?nickname=re%3Fay*&limit=50&offset=0")
    })

    it("passes other criteria on as they are, with the page", () => {
        expect(allDatesSearchPath("address", "192.0.2.", 50)).toBe("/v1/search/relays?address=192.0.2.&limit=50&offset=50")
        expect(allDatesSearchPath("as", "AS24940")).toBe("/v1/search/relays?as=AS24940&limit=50&offset=0")
    })

    it("ends the last page at the backend's limit of 1000 results", () => {
        expect(allDatesSearchPath("as", "24940", 950)).toBe("/v1/search/relays?as=24940&limit=50&offset=950")
        expect(allDatesSearchPath("as", "24940", 980)).toBe("/v1/search/relays?as=24940&limit=20&offset=980")
    })
})

describe("canLoadMoreAllDates", () => {
    it("loads more while the backend has more and the cap of 1000 is not reached", () => {
        expect(canLoadMoreAllDates(true, 950)).toBe(true)
        expect(canLoadMoreAllDates(false, 950)).toBe(false)
        // The backend still reports more matches, but rejects an offset of 1000
        expect(canLoadMoreAllDates(true, 1000)).toBe(false)
    })
})

describe("dayOfSearchResult", () => {
    const days = ["2023-05-20", "2024-01-02", "2024-03-01", "2024-03-09"]

    it("prefers the relay's descriptor day", () => {
        expect(dayOfSearchResult({day: "2024-03-01", months: ["2024-03"]}, days)).toBe("2024-03-01")
    })

    it("falls back to the latest day of the latest month the relay matched in", () => {
        expect(dayOfSearchResult({day: "2024-03-05", months: ["2023-05", "2024-03"]}, days)).toBe("2024-03-09")
        expect(dayOfSearchResult({day: "2024-04-05", months: ["2023-05", "2024-04"]}, days)).toBe("2023-05-20")
    })

    it("is undefined without map data in any of the months", () => {
        expect(dayOfSearchResult({day: "2022-01-05", months: ["2022-01"]}, days)).toBeUndefined()
    })
})
