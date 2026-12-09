import {backend} from "./util";

/*
 The relays of whole months in the compact form of `/v1/timeline/{month}`, which the map plays like a video. A month is
 a few hundred KB, while a single day of `/v1/days/{day}/relays` is several MB.
 */

interface TimelineMonthV1Dto {
    month: string
    latitudes: number[]
    longitudes: number[]
    /** 0 other, 1 guard, 2 exit */
    types: number[]
    /** Bit n is set if the relay was online on day n + 1 of the month */
    days: number[]
}

export const TimelineType = {Other: 0, Guard: 1, Exit: 2} as const

export interface TimelineMonth {
    month: string
    latitudes: Float64Array
    longitudes: Float64Array
    types: Uint8Array
    days: Uint32Array
    /** Positions in world pixels per zoom level, filled by the map when it draws the month */
    projected: Map<number, Float32Array>
}

interface Entry {
    promise: Promise<TimelineMonth>
    loaded?: TimelineMonth
    createdAt: number
}

// At a month per frame and 24 frames per second, a second of playback needs 24 months
const maxCachedMonths = 60
// The latest month grows during the day
const maxAgeMillis = 30 * 60 * 1000

const entries = new Map<string, Entry>()

const freshEntry = (month: string): Entry | undefined => {
    const entry = entries.get(month)
    if (entry && Date.now() - entry.createdAt > maxAgeMillis) {
        entries.delete(month)
        return undefined
    }
    return entry
}

/**
 * The relays of a month (YYYY-MM), from memory if requested recently. Failed requests are not kept.
 */
export function loadTimelineMonth(month: string): Promise<TimelineMonth> {
    const existing = freshEntry(month)
    if (existing) {
        entries.delete(month)
        entries.set(month, existing)
        return existing.promise
    }
    const entry: Entry = {createdAt: Date.now(), promise: undefined as unknown as Promise<TimelineMonth>}
    entry.promise = backend.get<TimelineMonthV1Dto>(`/v1/timeline/${month}`).then(({data}) => {
        if (!data || !Array.isArray(data.types)) throw new Error(`Unexpected timeline of ${month}`)
        const loaded: TimelineMonth = {
            month,
            latitudes: Float64Array.from(data.latitudes),
            longitudes: Float64Array.from(data.longitudes),
            types: Uint8Array.from(data.types),
            days: Uint32Array.from(data.days),
            projected: new Map(),
        }
        entry.loaded = loaded
        return loaded
    }).catch((error: unknown) => {
        if (entries.get(month) === entry) entries.delete(month)
        throw error
    })
    entries.set(month, entry)
    while (entries.size > maxCachedMonths) {
        entries.delete(entries.keys().next().value!)
    }
    return entry.promise
}

/**
 * Starts loading a month in the background, without reporting failures
 */
export function preloadTimelineMonth(month: string): void {
    loadTimelineMonth(month).catch(() => undefined)
}

/**
 * A month if it is already in memory
 */
export const loadedTimelineMonth = (month: string): TimelineMonth | undefined => freshEntry(month)?.loaded

/**
 * Forgets all months
 */
export function clearTimelineMonths(): void {
    entries.clear()
}

/**
 * Whether the entry at the index was online on the day (YYYY-MM-DD) of the month
 */
export const isOnline = (month: TimelineMonth, index: number, day: string): boolean =>
    (month.days[index] & (1 << (Number(day.slice(8, 10)) - 1))) !== 0
