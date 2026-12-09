import {describe, expect, it} from "vitest";

import {RelayLocationDto} from "../dto/relay";
import {
    buildGroupChanges,
    ComparisonPreset,
    describeGroupChange,
    diffRelays,
    distanceKm,
    findPresetDay,
    formatPercentChange,
    formatSigned,
    orderDays,
} from "./day-comparison";

const relay = (fingerprint: string, overrides: Partial<RelayLocationDto> = {}): RelayLocationDto => ({
    fingerprint,
    lat: 50,
    long: 8,
    country: "DE",
    flags: [],
    hasDetails: true,
    nickname: fingerprint.toLowerCase(),
    ...overrides,
})

describe("diffRelays", () => {
    it("finds appeared, disappeared, moved and unchanged relays by fingerprint", () => {
        const before = [relay("A"), relay("B"), relay("C", {lat: 1, long: 2})]
        const after = [relay("A"), relay("C", {lat: 1, long: 3}), relay("D")]

        const diff = diffRelays(before, after)

        expect(diff.appeared.map(r => r.fingerprint)).toEqual(["D"])
        expect(diff.disappeared.map(r => r.fingerprint)).toEqual(["B"])
        expect(diff.moved).toEqual([{before: before[2], after: after[1]}])
        expect(diff.unchangedCount).toBe(1)
    })

    it("ignores small shifts of the geolocation within a country", () => {
        // About 11 km apart, e.g. after a monthly update of the geolocation database
        const diff = diffRelays([relay("A", {lat: 50, long: 8})], [relay("A", {lat: 50.1, long: 8})])
        expect(diff.moved).toEqual([])
        expect(diff.unchangedCount).toBe(1)
    })

    it("counts a move to another country even if it is short", () => {
        const diff = diffRelays([relay("A", {lat: 50, long: 8})], [relay("A", {lat: 50.1, long: 8, country: "FR"})])
        expect(diff.moved).toHaveLength(1)
    })

    it("measures distances along the great circle", () => {
        // Berlin to Paris, about 878 km
        expect(distanceKm(relay("A", {lat: 52.52, long: 13.405}), relay("B", {lat: 48.857, long: 2.352}))).toBeCloseTo(878, -1)
    })

    it("treats every relay as appeared or disappeared if one day is empty", () => {
        expect(diffRelays([], [relay("A")]).appeared).toHaveLength(1)
        expect(diffRelays([relay("A")], []).disappeared).toHaveLength(1)
    })

    it("does not count other relay data like flags or weight as a change", () => {
        const diff = diffRelays([relay("A", {consensusWeight: 1})], [relay("A", {consensusWeight: 2, flags: [5]})])
        expect(diff).toEqual({appeared: [], disappeared: [], moved: [], unchangedCount: 1})
    })
})

describe("buildGroupChanges", () => {
    const byCountry = (r: RelayLocationDto) => r.country

    it("computes relay count and consensus weight changes per group", () => {
        const before = [relay("A", {consensusWeight: 100}), relay("B", {consensusWeight: 100})]
        const after = [relay("A", {consensusWeight: 97}), relay("B", {consensusWeight: 97}), relay("C", {consensusWeight: 0})]

        expect(buildGroupChanges(before, after, byCountry)).toEqual([{
            key: "DE",
            relaysBefore: 2,
            relaysAfter: 3,
            relayChange: 1,
            weightBefore: 200,
            weightAfter: 194,
            weightChange: -0.030000000000000027,
        }])
    })

    it("leaves out groups that did not change and sorts by the biggest relay change", () => {
        const before = [relay("A", {country: "US"}), relay("B", {country: "FR"}), relay("C", {country: "NL"})]
        const after = [
            relay("A", {country: "US"}),
            relay("D", {country: "NL"}), relay("E", {country: "NL"}), relay("F", {country: "NL"}),
        ]

        const changes = buildGroupChanges(before, after, byCountry)

        expect(changes.map(change => [change.key, change.relayChange])).toEqual([["NL", 2], ["FR", -1]])
    })

    it("reports groups that are new or gone and a weight drop to zero", () => {
        const changes = buildGroupChanges(
            [relay("A", {country: "FR", consensusWeight: 10})],
            [relay("B", {country: "NL", consensusWeight: 5})],
            byCountry,
        )
        const fr = changes.find(change => change.key === "FR")!
        const nl = changes.find(change => change.key === "NL")!
        expect(fr.weightChange).toBe(-1)
        expect(nl.weightChange).toBeUndefined()
        expect(describeGroupChange(fr)).toBe("−1 relay, gone")
        expect(describeGroupChange(nl)).toBe("+1 relay, new")
    })

    it("has no weight change if a day has no weights yet", () => {
        const changes = buildGroupChanges([relay("A", {consensusWeight: 10})], [relay("A"), relay("B")], byCountry)
        expect(changes[0].weightChange).toBeUndefined()
        expect(describeGroupChange(changes[0])).toBe("+1 relay")
    })

    it("keeps groups whose weight changed with the same relay count", () => {
        const changes = buildGroupChanges([relay("A", {consensusWeight: 100})], [relay("A", {consensusWeight: 150})], byCountry)
        expect(describeGroupChange(changes[0])).toBe("0 relays, +50 %")
    })

    it("skips relays without a group", () => {
        const byAs = (r: RelayLocationDto) => r.asNumber ?? undefined
        const changes = buildGroupChanges([], [relay("A"), relay("B", {asNumber: 3})], byAs)
        expect(changes.map(change => change.key)).toEqual([3])
    })
})

describe("formatting", () => {
    it("formats signed numbers with a real minus sign", () => {
        expect(formatSigned(12)).toBe("+12")
        expect(formatSigned(-3)).toBe("−3")
        expect(formatSigned(0)).toBe("0")
    })

    it("formats percent changes", () => {
        expect(formatPercentChange(-0.03)).toBe("−3 %")
        expect(formatPercentChange(0.1234)).toBe("+12 %")
        expect(formatPercentChange(0.0042)).toBe("+0.4 %")
        expect(formatPercentChange(0)).toBe("0 %")
    })

    it("describes a group change like the issue example", () => {
        expect(describeGroupChange({
            key: "DE", relaysBefore: 100, relaysAfter: 112, relayChange: 12, weightChange: -0.03,
        })).toBe("+12 relays, −3 %")
    })
})

describe("orderDays", () => {
    it("orders two days chronologically", () => {
        expect(orderDays("2024-05-02", "2024-05-01")).toEqual({earlier: "2024-05-01", later: "2024-05-02"})
        expect(orderDays("2024-05-01", "2024-05-02")).toEqual({earlier: "2024-05-01", later: "2024-05-02"})
    })
})

describe("findPresetDay", () => {
    const days = ["2023-05-10", "2024-04-01", "2024-04-30", "2024-05-01", "2024-05-08", "2024-05-09", "2024-05-10"]

    it("finds the exact day if available", () => {
        expect(findPresetDay("2024-05-10", ComparisonPreset.DayBefore, days)).toBe("2024-05-09")
        expect(findPresetDay("2024-05-08", ComparisonPreset.WeekBefore, days)).toBe("2024-05-01")
        expect(findPresetDay("2024-05-10", ComparisonPreset.YearBefore, days)).toBe("2023-05-10")
    })

    it("falls back to the closest earlier day within a week", () => {
        expect(findPresetDay("2024-05-10", ComparisonPreset.WeekBefore, days)).toBe("2024-05-01")
        expect(findPresetDay("2024-05-08", ComparisonPreset.MonthBefore, days)).toBe("2024-04-01")
    })

    it("finds nothing if the closest earlier day is too far away or missing", () => {
        expect(findPresetDay("2024-04-30", ComparisonPreset.MonthBefore, days)).toBeUndefined()
        expect(findPresetDay("2023-05-10", ComparisonPreset.DayBefore, days)).toBeUndefined()
    })
})
