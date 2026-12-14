import {getFullCountryName} from "./geojson";

/**
 * The field of a relay that matched a search. The nickname is checked first, then the fingerprint, the autonomous
 * system and the country, and only the first matching field is reported.
 */
export type RelaySearchField = "nickname" | "fingerprint" | "autonomousSystem" | "country"

/**
 * What the search needs of a relay
 */
export interface SearchableRelay {
    nickname: string
    fingerprint: string
    country: string
    asNumber?: number | null
}

export interface RelaySearchMatch {
    field: RelaySearchField
    /**
     * Describes the matched value for the result list, e.g. "AS24940 Hetzner Online GmbH". Undefined for the nickname,
     * which the list shows anyway.
     */
    description?: string
}

/**
 * The shortest fingerprint prefix that is searched, so that a few hexadecimal letters of a nickname ("bad", "cafe")
 * do not list every 16th relay
 */
export const MINIMUM_FINGERPRINT_PREFIX_LENGTH = 4

/**
 * The shortest search for a part of an autonomous system's or a country's name
 */
export const MINIMUM_NAME_SEARCH_LENGTH = 3

const HEX = /^[0-9a-f]+$/
const AS_NUMBER = /^(?:as\s*)?(\d+)$/

/**
 * Prepares a search, so that its parts are computed once and not for every relay
 */
export const parseRelaySearch = (search: string) => {
    const term = search.trim().toLowerCase()
    // Tor writes fingerprints with a leading $ in some places, e.g. in family lines
    const fingerprintPrefix = term.replace(/^\$/, "")
    const asNumber = term.match(AS_NUMBER)?.[1]
    return {
        term,
        fingerprintPrefix: fingerprintPrefix.length >= MINIMUM_FINGERPRINT_PREFIX_LENGTH && fingerprintPrefix.length <= 40
            && HEX.test(fingerprintPrefix) ? fingerprintPrefix : undefined,
        asNumber: asNumber ? Number(asNumber) : undefined,
        searchesNames: term.length >= MINIMUM_NAME_SEARCH_LENGTH,
    }
}

export type RelaySearch = ReturnType<typeof parseRelaySearch>

/**
 * Whether a search may match the name of an autonomous system, so that the names are worth loading
 */
export const searchesAutonomousSystemNames = (search: RelaySearch) => search.searchesNames && search.asNumber === undefined

/**
 * Matches a relay of the selected day against a search for its nickname (any part), its fingerprint (a prefix of at
 * least 4 characters or all of it), its autonomous system (the number, like "24940" or "AS24940", or a part of the
 * name) or its country (the code, like "de", or a part of the name).
 *
 * @param relay - The relay to match
 * @param search - The search, see [parseRelaySearch]
 * @param autonomousSystemNames - The names of the autonomous systems of the relay's month, as far as known
 * @returns which field matched, or undefined if none did. Every relay matches an empty search by its nickname.
 */
export const matchRelay = (
    relay: SearchableRelay,
    search: RelaySearch,
    autonomousSystemNames?: ReadonlyMap<number, string>,
): RelaySearchMatch | undefined => {
    const {term} = search
    if (relay.nickname.toLowerCase().includes(term)) return {field: "nickname"}

    const fingerprint = relay.fingerprint.toLowerCase()
    if (fingerprint === term || (search.fingerprintPrefix && fingerprint.startsWith(search.fingerprintPrefix))) {
        return {field: "fingerprint", description: relay.fingerprint}
    }

    const asNumber = relay.asNumber ?? undefined
    if (asNumber !== undefined) {
        const name = autonomousSystemNames?.get(asNumber)
        if (search.asNumber === asNumber ||
            (searchesAutonomousSystemNames(search) && name?.toLowerCase().includes(term))) {
            return {field: "autonomousSystem", description: name ? `AS${asNumber} ${name}` : `AS${asNumber}`}
        }
    }

    const countryName = getFullCountryName(relay.country)
    if (relay.country.toLowerCase() === term || (search.searchesNames && countryName.toLowerCase().includes(term))) {
        return {field: "country", description: countryName}
    }
    return undefined
}

/**
 * What a search across all dates (`/v1/search/relays`) looks for
 */
export type AllDatesSearchCriterion = "nickname" | "fingerprint" | "address" | "as"

const IPV4_OR_PREFIX = /^\d{1,3}(\.\d{1,3}){0,2}\.$|^\d{1,3}(\.\d{1,3}){3}$/
const FINGERPRINT_LIKE = /^\$?[0-9a-f]{4,40}$/i

/**
 * Guesses what a search term is: an IPv4 address or its first octets ending with a dot, an autonomous system ("AS24940"
 * or a plain number), a fingerprint (40 hexadecimal characters, or at least 8 with a digit in them) or else a nickname.
 */
export const guessAllDatesSearchCriterion = (term: string): AllDatesSearchCriterion => {
    const trimmed = term.trim()
    if (IPV4_OR_PREFIX.test(trimmed)) return "address"
    if (AS_NUMBER.test(trimmed.toLowerCase())) return "as"
    const hex = trimmed.replace(/^\$/, "")
    if (FINGERPRINT_LIKE.test(trimmed) && (hex.length === 40 || (hex.length >= 8 && /\d/.test(hex)))) {
        return "fingerprint"
    }
    return "nickname"
}

/**
 * The backend pages through at most this many results of a search across all dates (offset plus limit)
 */
export const MAX_ALL_DATES_SEARCH_RESULTS = 1000

/**
 * The path of a search across all dates. A nickname without wildcards matches any part of the nickname once it has
 * 3 characters, like the search of a day does; shorter ones have to match the whole nickname. The page ends at
 * MAX_ALL_DATES_SEARCH_RESULTS, the backend rejects pages beyond it.
 */
export const allDatesSearchPath = (criterion: AllDatesSearchCriterion, term: string, offset = 0, limit = 50) => {
    const trimmed = term.trim()
    const value = criterion === "nickname" && !/[*?]/.test(trimmed) && trimmed.length >= MINIMUM_NAME_SEARCH_LENGTH ?
        `*${trimmed}*` : trimmed
    const pageLimit = Math.max(1, Math.min(limit, MAX_ALL_DATES_SEARCH_RESULTS - offset))
    const parameters = new URLSearchParams({[criterion]: value, limit: String(pageLimit), offset: String(offset)})
    return `/v1/search/relays?${parameters.toString()}`
}

/**
 * The day a search result jumps to: the relay's latest descriptor day if the map has it, otherwise the latest day with
 * map data in the latest month the relay matched in. Undefined if the map has no day in any of these months.
 */
export const dayOfSearchResult = (
    result: { day: string, months: string[] },
    availableDays: readonly string[],
): string | undefined => {
    if (availableDays.includes(result.day)) return result.day
    const months = new Set(result.months)
    for (let index = availableDays.length - 1; index >= 0; index--) {
        if (months.has(availableDays[index].slice(0, 7))) return availableDays[index]
    }
    return undefined
}

/**
 * Whether another page of a search across all dates can be loaded: the backend has more matches (hasMore stays true
 * at the cap) and the loaded relays are below MAX_ALL_DATES_SEARCH_RESULTS
 */
export const canLoadMoreAllDates = (hasMore: boolean, loadedRelays: number) =>
    hasMore && loadedRelays < MAX_ALL_DATES_SEARCH_RESULTS
