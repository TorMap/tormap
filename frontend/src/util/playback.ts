import {addDays, addMonths, format, parseISO} from "date-fns";

/**
 * How far the timeline moves per step while it plays
 */
export type PlaybackStep = "day" | "week" | "month"

/**
 * The steps in the order the speed button cycles through them, with their short label and accessible name
 */
export const playbackSteps: { step: PlaybackStep, label: string, name: string }[] = [
    {step: "day", label: "1d", name: "1 day per step"},
    {step: "week", label: "1w", name: "1 week per step"},
    {step: "month", label: "1m", name: "1 month per step"},
]

/**
 * The step after the given one, wrapping around to the first
 */
export const nextPlaybackStep = (step: PlaybackStep): PlaybackStep => {
    const index = playbackSteps.findIndex(entry => entry.step === step)
    return playbackSteps[(index + 1) % playbackSteps.length].step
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
