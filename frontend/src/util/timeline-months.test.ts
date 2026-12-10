import {describe, expect, it} from "vitest";

import {mockBackend, reply} from "../test/mock-backend";
import {mercator} from "./timeline-gl";
import {loadedTimelineMonth, loadTimelineMonth} from "./timeline-months";

describe("timeline months", () => {
    it("loads a month once and merges relays at the same location with the same type", async () => {
        mockBackend.onGet("/v1/timeline/2024-03", {
            month: "2024-03",
            latitudes: [50.1, 50.1, 50.1, 40],
            longitudes: [8.2, 8.2, 8.2, -3],
            types: [2, 2, 0, 2],
            days: [1, 4 | (1 << 30), 2, 8],
        })
        const [month] = await Promise.all([loadTimelineMonth("2024-03"), loadTimelineMonth("2024-03")])
        expect(mockBackend.requested).toEqual(["GET /v1/timeline/2024-03"])
        expect(loadedTimelineMonth("2024-03")).toBe(month)
        expect([...month.types]).toEqual([2, 0, 2])
        expect([...month.days]).toEqual([(1 | 4 | (1 << 30)) >>> 0, 2, 8])
        const [x, y] = mercator(50.1, 8.2)
        expect(month.x[0]).toBeCloseTo(x, 12)
        expect(month.y[0]).toBeCloseTo(y, 12)
    })

    it("does not keep failed requests, e.g. from an older backend", async () => {
        mockBackend.onGet("/v1/timeline/2024-03", reply(404))
        await expect(loadTimelineMonth("2024-03")).rejects.toThrow()
        expect(loadedTimelineMonth("2024-03")).toBeUndefined()
        await expect(loadTimelineMonth("2024-03")).rejects.toThrow()
        expect(mockBackend.requested).toHaveLength(2)
    })
})
