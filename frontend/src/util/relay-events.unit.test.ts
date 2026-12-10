import {describe, expect, it} from "vitest"

import {RelayEventDto} from "../dto/relay"
import {eventsOfDay, formatEventDates, placeEvents, safeLinks, validEvents} from "./relay-events"

const event = (id: string, from: string, to: string | null, links = ["https://example.com/"]): RelayEventDto => ({
    id, title: id, from, to, countries: [], links, source: {name: "TorMap", url: "https://github.com/"},
})

const days = ["2024-01-01", "2024-01-02", "2024-01-03", "2024-01-05", "2024-01-06"]

describe("placeEvents", () => {
    it("places short events over their available days", () => {
        expect(placeEvents([event("a", "2024-01-02", "2024-01-05")], days))
            .toEqual([expect.objectContaining({startIndex: 1, endIndex: 3})])
    })

    it("places a one day event on a missing day onto the next day", () => {
        expect(placeEvents([event("a", "2024-01-04", "2024-01-04")], days))
            .toEqual([expect.objectContaining({startIndex: 3, endIndex: 3})])
    })

    it("places long and ongoing events on their first day only", () => {
        expect(placeEvents([event("a", "2024-01-01", "2024-12-31"), event("b", "2024-01-03", null)], days)).toEqual([
            expect.objectContaining({startIndex: 0, endIndex: 0}),
            expect.objectContaining({startIndex: 2, endIndex: 2}),
        ])
        // A long event that started before the first day has no first day to mark
        expect(placeEvents([event("c", "2023-01-01", "2024-01-06")], days)).toEqual([])
    })

    it("leaves out events outside the available days", () => {
        expect(placeEvents([event("a", "2023-01-01", "2023-01-02"), event("b", "2025-01-01", "2025-01-01")], days))
            .toEqual([])
    })
})

describe("eventsOfDay", () => {
    it("lists short events covering the day and long events starting on it", () => {
        const events = [event("short", "2024-01-01", "2024-01-03"), event("long", "2024-01-02", null), event("old", "2023-01-01", null)]
        expect(eventsOfDay(events, "2024-01-02").map(it => it.id)).toEqual(["short", "long"])
        expect(eventsOfDay(events, "2024-01-03").map(it => it.id)).toEqual(["short"])
    })
})

describe("validEvents and safeLinks", () => {
    it("drops malformed events and unsafe links", () => {
        expect(validEvents("<html>")).toEqual([])
        expect(validEvents([{id: 1}, event("a", "2024-1-1", null), event("b", "2024-01-02", "2024-01-01"), event("ok", "2024-01-01", null)])
            .map(it => it.id)).toEqual(["ok"])
        expect(safeLinks(event("a", "2024-01-01", null, ["javascript:alert(1)", "http://example.com", "https://u:p@example.com", "https://example.com/x"])))
            .toEqual(["https://example.com/x"])
    })

    it("formats the dates", () => {
        expect(formatEventDates(event("a", "2024-01-01", "2024-01-01"))).toBe("2024-01-01")
        expect(formatEventDates(event("a", "2024-01-01", "2024-01-03"))).toBe("2024-01-01 to 2024-01-03")
        expect(formatEventDates(event("a", "2024-01-01", null))).toBe("since 2024-01-01")
    })
})
