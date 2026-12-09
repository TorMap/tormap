import {differenceInCalendarDays, parseISO, subDays, subMonths, subYears, format} from "date-fns";

import {RelayLocationDto} from "../dto/relay";

/*
 Compares the relays of two days. Both lists come from `/v1/days/{day}/relays`, so no extra endpoint is needed. The
 comparison always runs from the earlier to the later day, whichever of them is the selected one.
 */

/**
 * A relay that is on the map on both days, but at other coordinates
 */
export interface MovedRelay {
    before: RelayLocationDto
    after: RelayLocationDto
}

export interface RelayDiff {
    /**
     * Relays of the later day that the earlier day does not have
     */
    appeared: RelayLocationDto[]

    /**
     * Relays of the earlier day that the later day does not have
     */
    disappeared: RelayLocationDto[]

    /**
     * Relays of both days in another country or at least `minMoveDistanceKm` away, e.g. after a new IP address
     */
    moved: MovedRelay[]

    /**
     * Relays of both days that did not move
     */
    unchangedCount: number
}

// The geolocation database is updated monthly, so the coordinates of many relays shift a little between months
// without a new location. Shorter shifts within the same country are not shown as a move.
export const minMoveDistanceKm = 50

/**
 * The great-circle distance between two relays in kilometers
 */
export const distanceKm = (a: RelayLocationDto, b: RelayLocationDto): number => {
    const toRadians = (degrees: number) => degrees * Math.PI / 180
    const dLat = toRadians(b.lat - a.lat)
    const dLong = toRadians(b.long - a.long)
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * Math.sin(dLong / 2) ** 2
    return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)))
}

const hasMoved = (before: RelayLocationDto, after: RelayLocationDto) =>
    before.country !== after.country || distanceKm(before, after) >= minMoveDistanceKm

/**
 * The relays that appeared, disappeared or moved from one day to another. Relays are matched by fingerprint.
 * @param before - The relays of the earlier day
 * @param after - The relays of the later day
 */
export const diffRelays = (before: RelayLocationDto[], after: RelayLocationDto[]): RelayDiff => {
    const beforeByFingerprint = new Map(before.map(relay => [relay.fingerprint, relay]))
    const afterFingerprints = new Set(after.map(relay => relay.fingerprint))
    const appeared: RelayLocationDto[] = []
    const moved: MovedRelay[] = []
    let unchangedCount = 0
    for (const relay of after) {
        const previous = beforeByFingerprint.get(relay.fingerprint)
        if (!previous) appeared.push(relay)
        else if (hasMoved(previous, relay)) moved.push({before: previous, after: relay})
        else unchangedCount++
    }
    const disappeared = before.filter(relay => !afterFingerprints.has(relay.fingerprint))
    return {appeared, disappeared, moved, unchangedCount}
}

/**
 * How the relays of a group, e.g. a country or an autonomous system, changed between two days
 */
export interface GroupChange<K> {
    key: K
    relaysBefore: number
    relaysAfter: number
    relayChange: number

    /**
     * Summed consensus weight, undefined if none of the group's relays on that day has a weight
     */
    weightBefore?: number
    weightAfter?: number

    /**
     * The relative change of the group's consensus weight, e.g. -0.03 for -3 %. Undefined if a weight is missing or
     * the group had no weight on the earlier day.
     */
    weightChange?: number
}

interface GroupTotals {
    relays: number
    weight?: number
}

const totalsByGroup = <K>(relays: RelayLocationDto[], keyOf: (relay: RelayLocationDto) => K | undefined) => {
    const totals = new Map<K, GroupTotals>()
    for (const relay of relays) {
        const key = keyOf(relay)
        if (key === undefined) continue
        const current = totals.get(key) ?? {relays: 0}
        current.relays++
        if (relay.consensusWeight != null) current.weight = (current.weight ?? 0) + relay.consensusWeight
        totals.set(key, current)
    }
    return totals
}

/**
 * The change of relay count and consensus weight of each group between two days. Groups whose relay count and weight
 * did not change are left out. The biggest changes of the relay count come first.
 * @param before - The relays of the earlier day
 * @param after - The relays of the later day
 * @param keyOf - The group of a relay, undefined for relays without a group (e.g. an unknown autonomous system)
 */
export const buildGroupChanges = <K>(
    before: RelayLocationDto[],
    after: RelayLocationDto[],
    keyOf: (relay: RelayLocationDto) => K | undefined,
): GroupChange<K>[] => {
    const totalsBefore = totalsByGroup(before, keyOf)
    const totalsAfter = totalsByGroup(after, keyOf)
    const keys = new Set([...totalsBefore.keys(), ...totalsAfter.keys()])
    const changes: GroupChange<K>[] = []
    for (const key of keys) {
        const previous = totalsBefore.get(key)
        const next = totalsAfter.get(key)
        const relaysBefore = previous?.relays ?? 0
        const relaysAfter = next?.relays ?? 0
        const weightBefore = previous?.weight
        const weightAfter = next?.weight
        const weightChange = weightBefore !== undefined && weightBefore > 0 && (weightAfter !== undefined || !next)
            ? (weightAfter ?? 0) / weightBefore - 1
            : undefined
        if (relaysBefore === relaysAfter && (weightChange === undefined || weightChange === 0)) continue
        changes.push({key, relaysBefore, relaysAfter, relayChange: relaysAfter - relaysBefore, weightBefore, weightAfter, weightChange})
    }
    return changes.sort((a, b) =>
        Math.abs(b.relayChange) - Math.abs(a.relayChange) || Math.abs(b.weightChange ?? 0) - Math.abs(a.weightChange ?? 0)
    )
}

/**
 * Formats a change with its sign, using a real minus sign, e.g. "+12" or "−3"
 */
export const formatSigned = (value: number): string =>
    value > 0 ? `+${value}` : value < 0 ? `−${-value}` : "0"

/**
 * Formats a relative change in percent, e.g. "+5 %" or "−3 %". Changes below one percent keep one decimal.
 */
export const formatPercentChange = (change: number): string => {
    const percent = change * 100
    const rounded = Math.abs(percent) < 1 ? Math.round(percent * 10) / 10 : Math.round(percent)
    return `${formatSigned(rounded)} %`
}

/**
 * Describes the change of a group in a few words, e.g. "+12 relays, −3 %" or "+1 relay, new"
 */
export const describeGroupChange = (change: GroupChange<unknown>): string => {
    const relays = `${formatSigned(change.relayChange)} ${Math.abs(change.relayChange) === 1 ? "relay" : "relays"}`
    if (change.relaysBefore === 0) return `${relays}, new`
    if (change.relaysAfter === 0) return `${relays}, gone`
    return change.weightChange !== undefined ? `${relays}, ${formatPercentChange(change.weightChange)}` : relays
}

/**
 * Orders two days chronologically
 */
export const orderDays = (first: string, second: string): { earlier: string, later: string } =>
    first <= second ? {earlier: first, later: second} : {earlier: second, later: first}

export enum ComparisonPreset {
    DayBefore = "Day before",
    WeekBefore = "Week before",
    MonthBefore = "Month before",
    YearBefore = "Year before",
}

const presetTargets: Record<ComparisonPreset, (day: Date) => Date> = {
    [ComparisonPreset.DayBefore]: day => subDays(day, 1),
    [ComparisonPreset.WeekBefore]: day => subDays(day, 7),
    [ComparisonPreset.MonthBefore]: day => subMonths(day, 1),
    [ComparisonPreset.YearBefore]: day => subYears(day, 1),
}

// A preset does not pick a day that is much further away than intended, e.g. after a long gap in the archive
const maxPresetDeviationDays = 7

/**
 * The available day for a preset like "Week before", relative to the given day. If the exact day is missing, the
 * closest earlier available day is used. Undefined if there is none within a week of the target.
 * @param day - The selected day (YYYY-MM-DD)
 * @param preset - How far to go back
 * @param availableDays - All available days in ascending order
 */
export const findPresetDay = (day: string, preset: ComparisonPreset, availableDays: string[]): string | undefined => {
    const target = format(presetTargets[preset](parseISO(day)), "yyyy-MM-dd")
    let candidate: string | undefined
    for (const availableDay of availableDays) {
        if (availableDay > target) break
        candidate = availableDay
    }
    if (!candidate || candidate === day) return undefined
    return differenceInCalendarDays(parseISO(target), parseISO(candidate)) <= maxPresetDeviationDays ? candidate : undefined
}
