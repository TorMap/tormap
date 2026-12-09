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
