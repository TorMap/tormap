import {PlaybackStep} from "./playback";
import {mercator} from "./timeline-gl";
import {backend} from "./util";

/*
 The frames of the timeline video in the compact form of `/v1/timeline/{step}/{period}`: the days a step shows (every
 day, the first day of each week or the first day of each month), with the relays merged per location and type. A
 period holds at most 31 frames: a month of days, a quarter of weeks or a year of months. Playing weeks or months per
 second downloads only the days it shows.
 */

interface TimelineFramesV1Dto {
    step: string
    period: string
    /** The day (YYYY-MM-DD) of each frame */
    frames: string[]
    latitudes: number[]
    longitudes: number[]
    /** 0 other, 1 guard, 2 exit */
    types: number[]
    /** Bit n is set if relays at the location were online in frame n */
    online: number[]
}

export const TimelineType = {Other: 0, Guard: 1, Exit: 2} as const

export interface TimelineFrames {
    /** step/period, e.g. week/2024-Q2 */
    key: string
    /** Days since 1970-01-01 of each frame, ascending */
    frames: number[]
    /** Web Mercator positions (0 to 1) */
    x: Float64Array
    y: Float64Array
    types: Uint8Array
    days: Uint32Array
}

const millisPerDay = 24 * 60 * 60 * 1000

/** Days since 1970-01-01 of a day (YYYY-MM-DD) */
export const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / millisPerDay)

/** The day (YYYY-MM-DD) of a number of days since 1970-01-01 */
export const dayOfNumber = (number: number) => new Date(Math.floor(number) * millisPerDay).toISOString().slice(0, 10)

/**
 * The key (step/period) of the frames that contain a day (YYYY-MM-DD)
 */
export const timelinePeriodOf = (step: PlaybackStep, day: string): string => {
    switch (step) {
        case "day":
            return `day/${day.slice(0, 7)}`
        case "week":
            return `week/${day.slice(0, 4)}-Q${Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1}`
        case "month":
            return `month/${day.slice(0, 4)}`
    }
}

interface Entry {
    promise: Promise<TimelineFrames>
    loaded?: TimelineFrames
    createdAt: number
}

// A few seconds ahead at any speed, and the way back for a replay
const maxCachedPeriods = 60
// The latest period grows during the day
const maxAgeMillis = 30 * 60 * 1000

// The video asks for the upcoming periods on every animation frame, so a failed one is only requested again after a
// while. Otherwise every visitor who plays the timeline would send requests nonstop to a backend that is busy or down.
const retryDelayMillis = 5000

const entries = new Map<string, Entry>()
// When the last request of a period failed
const failedAt = new Map<string, number>()

const freshEntry = (key: string): Entry | undefined => {
    const entry = entries.get(key)
    if (entry && Date.now() - entry.createdAt > maxAgeMillis) {
        entries.delete(key)
        return undefined
    }
    return entry
}

const toFrames = (key: string, data: TimelineFramesV1Dto): TimelineFrames => {
    const count = data.types.length
    const x = new Float64Array(count)
    const y = new Float64Array(count)
    for (let i = 0; i < count; i++) {
        [x[i], y[i]] = mercator(data.latitudes[i], data.longitudes[i])
    }
    return {
        key,
        frames: data.frames.map(dayNumber),
        x,
        y,
        types: Uint8Array.from(data.types),
        days: Uint32Array.from(data.online.map(value => value >>> 0)),
    }
}

/**
 * The frames of a period (see timelinePeriodOf), from memory if requested recently. Failed requests are not kept.
 */
export function loadTimelineFrames(key: string): Promise<TimelineFrames> {
    const existing = freshEntry(key)
    if (existing) {
        entries.delete(key)
        entries.set(key, existing)
        return existing.promise
    }
    const entry: Entry = {createdAt: Date.now(), promise: undefined as unknown as Promise<TimelineFrames>}
    entry.promise = backend.get<TimelineFramesV1Dto>(`/v1/timeline/${key}`).then(({data}) => {
        if (!data || !Array.isArray(data.types) || !Array.isArray(data.frames)) throw new Error(`Unexpected timeline of ${key}`)
        const loaded = toFrames(key, data)
        entry.loaded = loaded
        failedAt.delete(key)
        return loaded
    }).catch((error: unknown) => {
        if (entries.get(key) === entry) entries.delete(key)
        failedAt.set(key, Date.now())
        throw error
    })
    entries.set(key, entry)
    while (entries.size > maxCachedPeriods) {
        entries.delete(entries.keys().next().value!)
    }
    return entry.promise
}

/**
 * Starts loading a period in the background, without reporting failures. Does nothing for a few seconds after a failed
 * request of the period, so it can be called on every animation frame.
 */
export function preloadTimelineFrames(key: string): void {
    const lastFailure = failedAt.get(key)
    if (lastFailure !== undefined && Date.now() - lastFailure < retryDelayMillis) return
    loadTimelineFrames(key).catch(() => undefined)
}

/**
 * The frames of a period if they are already in memory
 */
export const loadedTimelineFrames = (key: string): TimelineFrames | undefined => freshEntry(key)?.loaded

/**
 * Forgets all frames
 */
export function clearTimelineFrames(): void {
    entries.clear()
    failedAt.clear()
}
