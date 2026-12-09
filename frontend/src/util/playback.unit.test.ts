import {describe, expect, it} from "vitest";

import {nextPlaybackStep, upcomingPlaybackDays} from "./playback";

const days = ["2024-01-01", "2024-01-02", "2024-01-05", "2024-01-08", "2024-01-20", "2024-02-01", "2024-03-15"]

describe("upcomingPlaybackDays", () => {
    it("moves one available day per day step", () => {
        expect(upcomingPlaybackDays(days, 0, "day", 3)).toEqual([1, 2, 3])
    })

    it("moves to the first available day at least a week or a month later", () => {
        // 2024-01-01 + 7 days = 2024-01-08, + 7 days = 2024-01-15 -> 2024-01-20
        expect(upcomingPlaybackDays(days, 0, "week", 2)).toEqual([3, 4])
        // 2024-01-01 -> 2024-02-01 -> 2024-03-01, which is missing, so 2024-03-15
        expect(upcomingPlaybackDays(days, 0, "month", 3)).toEqual([5, 6])
    })

    it("ends at the last day", () => {
        expect(upcomingPlaybackDays(days, 5, "week", 3)).toEqual([6])
        expect(upcomingPlaybackDays(days, 6, "day", 3)).toEqual([])
        expect(upcomingPlaybackDays(days, -1, "day", 3)).toEqual([])
    })
})

describe("nextPlaybackStep", () => {
    it("cycles through day, week and month", () => {
        expect(nextPlaybackStep("day")).toBe("week")
        expect(nextPlaybackStep("week")).toBe("month")
        expect(nextPlaybackStep("month")).toBe("day")
    })
})
