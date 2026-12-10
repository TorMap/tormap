import {describe, expect, it} from "vitest";

import {makeSettings} from "../test/fixtures";
import {RelayFlag, RelayType} from "../types/relay";
import {CountryMetric} from "../types/settings";
import {parseStoredSettings} from "./settings-storage";
import {SizeMetric} from "./relay-metrics";

describe("parseStoredSettings", () => {
    const defaults = makeSettings()

    it.each([
        ["nothing is stored", null],
        ["invalid JSON", "{"],
        ["a non object", "[true]"],
        ["null", "null"],
    ])("returns the defaults if %s", (_name, json) => {
        expect(parseStoredSettings(json, defaults)).toEqual(defaults)
    })

    it("restores stored settings", () => {
        const stored = makeSettings({
            sortCountry: true,
            selectedCountry: "DE",
            sortFamily: true,
            sortAutonomousSystem: true,
            aggregateCoordinates: true,
            heatMap: true,
            showRelayTypes: {[RelayType.Exit]: false, [RelayType.Guard]: true, [RelayType.Other]: false},
            relayTypeColors: {[RelayType.Exit]: "#000001", [RelayType.Guard]: "#000002", [RelayType.Other]: "#000003"},
        })
        stored.relaysMustHaveFlag[RelayFlag.Stable] = true
        expect(parseStoredSettings(JSON.stringify(stored), defaults)).toEqual(stored)
    })

    it("does not restore a selected family", () => {
        const parsed = parseStoredSettings(JSON.stringify({sortFamily: true, selectedFamily: 42}), defaults)
        expect(parsed.sortFamily).toBe(true)
        expect(parsed.selectedFamily).toBeUndefined()
    })

    it("restores the autonomous system grouping, but not a selected autonomous system", () => {
        const parsed = parseStoredSettings(JSON.stringify({sortAutonomousSystem: true, selectedAutonomousSystem: 24940}), defaults)
        expect(parsed.sortAutonomousSystem).toBe(true)
        expect(parsed.selectedAutonomousSystem).toBeUndefined()
    })

    it("keeps defaults for missing settings", () => {
        const parsed = parseStoredSettings(JSON.stringify({heatMap: true, showRelayTypes: {[RelayType.Exit]: false}}), defaults)
        expect(parsed).toEqual({
            ...defaults,
            heatMap: true,
            showRelayTypes: {...defaults.showRelayTypes, [RelayType.Exit]: false},
        })
    })

    it("ignores invalid values and unknown keys", () => {
        const parsed = parseStoredSettings(JSON.stringify({
            sortCountry: "yes",
            selectedCountry: 1,
            heatMap: null,
            showRelayTypes: [false, false, false],
            relaysMustHaveFlag: {[RelayFlag.Exit]: 1, 99: true},
            relayTypeColors: {[RelayType.Exit]: "red", [RelayType.Guard]: "#FFD371", [RelayType.Other]: "#123456;x"},
            unknown: true,
        }), defaults)
        expect(parsed).toEqual(defaults)
    })
})

describe("parseStoredSettings consensus weight settings", () => {
    const defaults = makeSettings()

    it("restores a valid relay count and the sizing", () => {
        const parsed = parseStoredSettings(JSON.stringify({sizeByWeight: true, topRelayCount: 100}), defaults)
        expect(parsed.sizeByWeight).toBe(true)
        expect(parsed.topRelayCount).toBe(100)
    })

    it.each([[7], [-1], ["100"], [null], [1e9]])("ignores the unknown relay count %j", (count) => {
        expect(parseStoredSettings(JSON.stringify({topRelayCount: count}), defaults).topRelayCount).toBeUndefined()
    })

    it("ignores a sizing that is not a boolean", () => {
        expect(parseStoredSettings(JSON.stringify({sizeByWeight: "yes"}), defaults).sizeByWeight).toBe(false)
    })

    it("restores a known size metric and ignores others", () => {
        expect(parseStoredSettings(JSON.stringify({sizeMetric: "traffic"}), defaults).sizeMetric).toBe(SizeMetric.Traffic)
        expect(parseStoredSettings(JSON.stringify({sizeMetric: "speed"}), defaults).sizeMetric).toBe(SizeMetric.ConsensusWeight)
    })

    it("restores the traffic animation only as a boolean", () => {
        expect(parseStoredSettings(JSON.stringify({showTrafficAnimation: true}), defaults).showTrafficAnimation).toBe(true)
        expect(parseStoredSettings(JSON.stringify({showTrafficAnimation: 1}), defaults).showTrafficAnimation).toBe(false)
    })
})

describe("parseStoredSettings country usage setting", () => {
    const defaults = makeSettings()

    it("restores the layer setting", () => {
        expect(parseStoredSettings(JSON.stringify({showCountryUsage: true}), defaults).showCountryUsage).toBe(true)
    })

    it("ignores a value that is not a boolean", () => {
        expect(parseStoredSettings(JSON.stringify({showCountryUsage: 1}), defaults).showCountryUsage).toBe(false)
    })

    it("keeps a known country metric and ignores unknown ones", () => {
        expect(parseStoredSettings(JSON.stringify({countryMetric: "usersPerMillion"}), defaults).countryMetric).toBe(CountryMetric.UsersPerMillion)
        expect(parseStoredSettings(JSON.stringify({countryMetric: "bogus"}), defaults).countryMetric).toBe(defaults.countryMetric)
        expect(parseStoredSettings(JSON.stringify({countryMetric: 3}), defaults).countryMetric).toBe(defaults.countryMetric)
    })
})
