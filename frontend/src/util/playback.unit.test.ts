import {describe, expect, it} from "vitest";

import {nextPlaybackSpeed, playbackSpeeds, playbackStepOf, upcomingPlaybackDays} from "./playback";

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

describe("playback speeds", () => {
    it("cycles through the speeds", () => {
        expect(playbackSpeeds.map(speed => speed.label)).toEqual(["1w/s", "1m/s", "6m/s", "2y/s"])
        expect(nextPlaybackSpeed(playbackSpeeds[0])).toBe(playbackSpeeds[1])
        expect(nextPlaybackSpeed(playbackSpeeds[3])).toBe(playbackSpeeds[0])
    })

    it("plays days, weeks or months depending on the speed", () => {
        expect(playbackSpeeds.map(playbackStepOf)).toEqual(["day", "day", "week", "month"])
    })
})
