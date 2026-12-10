import {RelayEventDto} from "../dto/relay"

/**
 * Events longer than this many days are only marked on their first day, so that long lasting events (some last
 * for years) do not cover the timeline
 */
export const MAX_SPAN_DAYS = 31

export interface PlacedEvent {
    event: RelayEventDto

    /**
     * Index of the first available day of the event
     */
    startIndex: number

    /**
     * Index of the last available day the event is drawn on
     */
    endIndex: number
}

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function daysBetween(from: string, to: string): number {
    return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/** Index of the first day that is not before the given day, `days.length` if there is none */
function lowerBound(days: string[], day: string): number {
    let low = 0
    let high = days.length
    while (low < high) {
        const middle = (low + high) >> 1
        if (days[middle] < day) low = middle + 1
        else high = middle
    }
    return low
}

/** Whether the event is shown over its whole span instead of only on its first day */
export function isShortEvent(event: RelayEventDto): boolean {
    return !!event.to && daysBetween(event.from, event.to) <= MAX_SPAN_DAYS
}

/**
 * Only https links are shown, whatever the API returns
 */
export function safeLinks(event: RelayEventDto): string[] {
    return event.links.filter(link => {
        try {
            const url = new URL(link)
            return url.protocol === "https:" && url.username === "" && url.password === ""
        } catch {
            return false
        }
    })
}

/**
 * Drops events that are not well-formed, so a wrong response can not break the timeline
 */
export function validEvents(data: unknown): RelayEventDto[] {
    if (!Array.isArray(data)) return []
    return data.filter((event): event is RelayEventDto =>
        typeof event === "object" && event !== null &&
        typeof event.id === "string" && typeof event.title === "string" &&
        typeof event.from === "string" && DAY_PATTERN.test(event.from) &&
        (event.to === null || event.to === undefined || (typeof event.to === "string" && DAY_PATTERN.test(event.to) && event.to >= event.from)) &&
        Array.isArray(event.links) && event.links.every((link: unknown) => typeof link === "string") &&
        typeof event.source === "object" && event.source !== null && typeof event.source.name === "string"
    )
}

/**
 * Places the events on the available days of the timeline. Events outside the available days are left out.
 * @param events - The events, any order
 * @param days - The available days, oldest first
 */
export function placeEvents(events: RelayEventDto[], days: string[]): PlacedEvent[] {
    if (days.length === 0) return []
    return events.flatMap(event => {
        const startIndex = lowerBound(days, event.from)
        if (startIndex >= days.length) return []
        const lastDay = isShortEvent(event) ? event.to! : event.from
        // The last available day that is not after the last day of the event
        const afterLastDay = lowerBound(days, lastDay)
        const endIndex = days[afterLastDay] === lastDay ? afterLastDay : afterLastDay - 1
        if (endIndex < startIndex) {
            // No available day within the event: mark the next available day only if it directly follows
            return daysBetween(lastDay, days[startIndex]) <= 1 ? [{event, startIndex, endIndex: startIndex}] : []
        }
        return [{event, startIndex, endIndex}]
    })
}

/**
 * The events to describe for a selected day: short events that cover it, and long events that start on it
 */
export function eventsOfDay(events: RelayEventDto[], day: string): RelayEventDto[] {
    return events.filter(event => isShortEvent(event) ? event.from <= day && day <= event.to! : event.from === day)
}

/** The dates of an event for people, e.g. "2014-12-26 to 2014-12-28" */
export function formatEventDates(event: RelayEventDto): string {
    if (!event.to) return `since ${event.from}`
    return event.to === event.from ? event.from : `${event.from} to ${event.to}`
}
