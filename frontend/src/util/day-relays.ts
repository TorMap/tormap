import {RelayLocationDto, RelayV1Dto} from "../dto/relay";
import {toRelayLocation} from "./api-v1";
import {backend} from "./util";

/*
 Keeps the relays of the last few days in memory, so a day that was preloaded (e.g. by timeline playback) is shown at
 once. Entries expire, so the latest day, which still grows during the day, is fetched again later.
 */

export interface DayRelays {
    relays: RelayLocationDto[]
    /** When the service worker answered from its offline copy: the time the data was downloaded (ISO 8601) */
    cachedAt?: string
}

interface Entry {
    promise: Promise<DayRelays>
    loaded?: DayRelays
    createdAt: number
}

const maxCachedDays = 8
const maxAgeMillis = 5 * 60 * 1000

const entries = new Map<string, Entry>()

const freshEntry = (day: string): Entry | undefined => {
    const entry = entries.get(day)
    if (entry && Date.now() - entry.createdAt > maxAgeMillis) {
        entries.delete(day)
        return undefined
    }
    return entry
}

/**
 * The relays of a day, from memory if they were requested recently. Failed requests are not kept.
 * @param day Day in form of YYYY-MM-DD
 */
export function loadDayRelays(day: string): Promise<DayRelays> {
    const existing = freshEntry(day)
    if (existing) {
        // Most recently used days are kept longest
        entries.delete(day)
        entries.set(day, existing)
        return existing.promise
    }
    const entry: Entry = {createdAt: Date.now(), promise: Promise.resolve({relays: []})}
    entry.promise = backend.get<RelayV1Dto[]>(`/v1/days/${day}/relays`).then(response => {
        const loaded = {relays: response.data.map(toRelayLocation), cachedAt: response.cachedAt}
        entry.loaded = loaded
        return loaded
    }, (error: unknown) => {
        if (entries.get(day) === entry) entries.delete(day)
        throw error
    })
    entries.set(day, entry)
    while (entries.size > maxCachedDays) {
        entries.delete(entries.keys().next().value!)
    }
    return entry.promise
}

/**
 * Starts loading the relays of a day in the background, without reporting failures
 */
export function preloadDayRelays(day: string): void {
    loadDayRelays(day).catch(() => undefined)
}

/**
 * The relays of a day if they are already in memory, so they can be shown without waiting
 */
export const loadedDayRelays = (day: string): DayRelays | undefined => freshEntry(day)?.loaded

/**
 * Forgets all days, so they are requested again
 */
export function clearDayRelays(): void {
    entries.clear()
}
