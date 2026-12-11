import {describe, expect, it} from "vitest";

import {mockBackend, reply} from "../test/mock-backend";
import {mercator} from "./timeline-gl";
import {dayNumber, dayOfNumber, loadedTimelineFrames, loadTimelineFrames, timelinePeriodOf} from "./timeline-frames";

describe("timeline frames", () => {
    it("loads a period once", async () => {
        mockBackend.onGet("/v1/timeline/week/2024-Q2", {
            step: "week",
            period: "2024-Q2",
            frames: ["2024-04-01", "2024-04-08"],
            latitudes: [50.1, 40],
            longitudes: [8.2, -3],
            types: [2, 0],
            online: [3, -2147483648],
        })
        const [frames] = await Promise.all([loadTimelineFrames("week/2024-Q2"), loadTimelineFrames("week/2024-Q2")])
        expect(mockBackend.requested).toEqual(["GET /v1/timeline/week/2024-Q2"])
        expect(loadedTimelineFrames("week/2024-Q2")).toBe(frames)
        expect(frames.frames).toEqual([dayNumber("2024-04-01"), dayNumber("2024-04-08")])
        expect([...frames.types]).toEqual([2, 0])
        expect([...frames.days]).toEqual([3, 2147483648])
        const [x, y] = mercator(50.1, 8.2)
        expect(frames.x[0]).toBeCloseTo(x, 12)
        expect(frames.y[0]).toBeCloseTo(y, 12)
    })

    it("does not keep failed requests, e.g. from an older backend", async () => {
        mockBackend.onGet("/v1/timeline/day/2024-03", reply(404))
        await expect(loadTimelineFrames("day/2024-03")).rejects.toThrow()
        expect(loadedTimelineFrames("day/2024-03")).toBeUndefined()
        await expect(loadTimelineFrames("day/2024-03")).rejects.toThrow()
        expect(mockBackend.requested).toHaveLength(2)
    })

    it("names the period of a day for each step", () => {
        expect(timelinePeriodOf("day", "2024-05-17")).toBe("day/2024-05")
        expect(timelinePeriodOf("week", "2024-03-31")).toBe("week/2024-Q1")
        expect(timelinePeriodOf("week", "2024-04-01")).toBe("week/2024-Q2")
        expect(timelinePeriodOf("week", "2024-12-31")).toBe("week/2024-Q4")
        expect(timelinePeriodOf("month", "2024-05-17")).toBe("month/2024")
    })

    it("counts days since 1970", () => {
        expect(dayNumber("1970-01-02")).toBe(1)
        expect(dayOfNumber(dayNumber("2024-02-29"))).toBe("2024-02-29")
        expect(dayOfNumber(dayNumber("2024-02-29") + 0.9)).toBe("2024-02-29")
    })
})
