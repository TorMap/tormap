import {addDays, addMonths, format, parseISO} from "date-fns";

/**
 * How far the timeline moves per step while it plays
 */
export type PlaybackStep = "day" | "week" | "month"

/**
 * A playback speed: how much time the timeline covers per second while it plays as a video
 */
export interface PlaybackSpeed {
    /** Short label of the speed button */
    label: string
    /** Accessible name */
    name: string
    daysPerSecond: number
}

/**
 * The speeds in the order the speed button cycles through them
 */
export const playbackSpeeds: PlaybackSpeed[] = [
    {label: "1w/s", name: "1 week per second", daysPerSecond: 7},
    {label: "1m/s", name: "1 month per second", daysPerSecond: 365.25 / 12},
    {label: "6m/s", name: "6 months per second", daysPerSecond: 365.25 / 2},
    {label: "2y/s", name: "2 years per second", daysPerSecond: 365.25 * 2},
]

/**
 * The speed after the given one, wrapping around to the first
 */
export const nextPlaybackSpeed = (speed: PlaybackSpeed): PlaybackSpeed =>
    playbackSpeeds[(playbackSpeeds.indexOf(speed) + 1) % playbackSpeeds.length]

/**
 * The frames a speed plays: the finest step that needs at most about 30 frames per second, so slow speeds show every
 * day and fast ones download only a day per week or month. Day by day playback (the fallback) moves by the same step.
 */
export const playbackStepOf = (speed: PlaybackSpeed): PlaybackStep => {
    if (speed.daysPerSecond <= 32) return "day"
    if (speed.daysPerSecond <= 7 * 32) return "week"
    return "month"
}

const addStep = (day: string, step: PlaybackStep): string => {
    const date = parseISO(day)
    switch (step) {
        case "day":
            return format(addDays(date, 1), "yyyy-MM-dd")
        case "week":
            return format(addDays(date, 7), "yyyy-MM-dd")
        case "month":
            return format(addMonths(date, 1), "yyyy-MM-dd")
    }
}

/**
 * The indices of the next days playback selects after the day at the given index. A step that lands on a day without
 * data moves on to the next available day, so gaps in the archive are skipped.
 * @param availableDays all available days in ascending order
 * @param index the index of the currently shown day
 * @param step how far each step moves
 * @param count how many upcoming days to return at most
 */
export const upcomingPlaybackDays = (availableDays: string[], index: number, step: PlaybackStep, count: number): number[] => {
    const result: number[] = []
    let current = index
    while (result.length < count && current >= 0 && current < availableDays.length - 1) {
        if (step === "day") {
            current += 1
        } else {
            const target = addStep(availableDays[current], step)
            const found = availableDays.findIndex((day, i) => i > current && day >= target)
            current = found === -1 ? availableDays.length - 1 : found
        }
        result.push(current)
    }
    return result
}
