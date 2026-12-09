import {describe, expect, it} from "vitest";

import {mockBackend, reply} from "../test/mock-backend";
import {isOnline, loadedTimelineMonth, loadTimelineMonth} from "./timeline-months";

describe("timeline months", () => {
    it("loads a month once and tells on which days each relay was online", async () => {
        mockBackend.onGet("/v1/timeline/2024-03", {
            month: "2024-03", latitudes: [50.1], longitudes: [8.2], types: [2], days: [1 | 4 | (1 << 30)],
        })
        const [month] = await Promise.all([loadTimelineMonth("2024-03"), loadTimelineMonth("2024-03")])
        expect(mockBackend.requested).toEqual(["GET /v1/timeline/2024-03"])
        expect(loadedTimelineMonth("2024-03")).toBe(month)
        expect(month.types[0]).toBe(2)
        expect(isOnline(month, 0, "2024-03-01")).toBe(true)
        expect(isOnline(month, 0, "2024-03-02")).toBe(false)
        expect(isOnline(month, 0, "2024-03-03")).toBe(true)
        expect(isOnline(month, 0, "2024-03-31")).toBe(true)
    })

    it("does not keep failed requests, e.g. from an older backend", async () => {
        mockBackend.onGet("/v1/timeline/2024-03", reply(404))
        await expect(loadTimelineMonth("2024-03")).rejects.toThrow()
        expect(loadedTimelineMonth("2024-03")).toBeUndefined()
        await expect(loadTimelineMonth("2024-03")).rejects.toThrow()
        expect(mockBackend.requested).toHaveLength(2)
    })
})
