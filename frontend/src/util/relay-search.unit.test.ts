import {describe, expect, it} from "vitest";

import {matchRelay, parseRelaySearch, searchesAutonomousSystemNames, SearchableRelay} from "./relay-search";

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
