import {RelayFlag} from "../types/relay";

/**
 * A relay of a day as API v1 returns it (`/v1/days/{day}/relays`, see api/openapi-v1.json)
 */
export interface RelayV1Dto {
    fingerprint: string
    /**
     * Missing if the relay has no details (server descriptor) in that month
     */
    nickname?: string | null
    country: string
    lat: number
    long: number
    flags: string[]
    consensusWeight?: number | null
    autonomousSystemNumber?: number | null
    familyId?: number | null
    /**
     * Bytes per second the relay observed itself, from its latest server descriptor of the month. Self-reported
     * capacity, not measured traffic. Missing from older backends and for relays without details in the month.
     */
    bandwidthObserved?: number | null
}

/**
 * The bytes a relay read and wrote on a day (UTC), as API v1 returns them (`/v1/days/{day}/traffic`). Relays report
 * them in their extra-info descriptors.
 */
export interface RelayTrafficDto {
    fingerprint: string
    readBytes: number
    writtenBytes: number
}

/**
 * The bytes a relay read and wrote on a day (`/v1/relays/{fingerprint}/traffic?month=`)
 */
export interface DailyTrafficDto {
    day: string
    readBytes: number
    writtenBytes: number
}

/**
 * The `bandwidth-weights` of the first consensus of a day (`/v1/days/{day}/bandwidth-weights`). Tor clients use them
 * with the consensus weights to pick guard, middle and exit relays. The values are fractions of `scale`.
 */
export interface BandwidthWeightsDto {
    day: string
    scale: number
    weights: Record<string, number>
}

/**
 * A relay of the selected day, as the map uses it. Built from a [RelayV1Dto] by `toRelayLocation`.
 */
export interface RelayLocationDto {
    lat: number
    long: number
    country: string
    flags?: RelayFlag[] | null
    /**
     * The identity of the relay in Tor. Its details are requested by fingerprint and month.
     */
    fingerprint: string
    /**
     * Whether the relay has details in the month of the day. Relays without details can not be shown in the dialog.
     */
    hasDetails: boolean
    familyId?: number | null
    /**
     * Empty if the relay has no details
     */
    nickname: string

    /**
     * The weight clients use for path selection. Not a measured bandwidth. Missing until the day got reprocessed.
     */
    consensusWeight?: number | null

    /**
     * The number of the autonomous system the relay is located in. Missing for unknown systems.
     */
    asNumber?: number | null

    /**
     * Bytes per second the relay observed itself (self-reported capacity, not measured traffic). Missing if unknown.
     * Named differently from `RelayDetailsDto.bandwidthObserved`, so both can be merged into one object.
     */
    observedBandwidth?: number | null

    /**
     * Bytes the relay wrote on the day, as reported in its extra-info descriptors. Missing if unknown.
     */
    writtenBytes?: number | null

    /**
     * Bytes the relay read on the day, as reported in its extra-info descriptors. Missing if unknown.
     */
    readBytes?: number | null
}

export interface AutonomousSystemDto {
    number: number
    name?: string | null
}

export interface CountryUsageDto {
    /**
     * ISO 3166-1 alpha-2 code in upper case
     */
    country: string
    users: number
    lower?: number | null
    upper?: number | null

    /**
     * The percentage of the network that contributed to the estimate of the day. Low values are less reliable.
     */
    frac: number
}

/**
 * Population and internet users of a country from the World Bank (`/v1/country-statistics/{day}`). The values are of
 * the year of the requested day or, because the World Bank lags behind, the latest earlier year with a value.
 */
export interface CountryStatisticsDto {
    /**
     * ISO 3166-1 alpha-2 code in upper case
     */
    country: string
    population?: number | null
    populationYear?: number | null
    /**
     * The share of the population using the internet, from 0 to 100
     */
    internetUsersPercent?: number | null
    internetUsersYear?: number | null
}

export interface DailyRelayCountDto {
    day: string
    total: number
    exit: number
    guard: number
    other: number
}

/**
 * The details of a relay in a month, as API v1 returns them (`/v1/relays/{fingerprint}?month=`)
 */
export interface RelayDetailsDto {
    month: string
    day: string
    address: string
    autonomousSystemName: string
    autonomousSystemNumber?: number | null
    allowSingleHopExits: boolean
    nickname: string
    bandwidthRate: number
    bandwidthBurst: number
    bandwidthObserved: number
    platform: string
    protocols: string
    fingerprint: string
    hibernating: boolean
    uptime: number
    contact: string
    familyEntries: string
    familyKeys: string[]
    familyId?: number | null
    cachesExtraInfo: boolean
    hiddenServiceDir: boolean
    linkProtocolVersions: string
    circuitProtocolVersions: string
    tunnelledDirServer: boolean
    confirmedFamilyMembers: RelayIdentifierDto[]
    verifiedHostNames: string[]
    unverifiedHostNames: string[]
}

/**
 * A month in which a relay published a server descriptor (`/v1/relays/{fingerprint}/months`)
 */
export interface RelayMonthDto {
    month: string
    /**
     * The day of the relay's latest server descriptor in the month
     */
    day: string
    nickname: string
    address: string
    autonomousSystemNumber?: number | null
    autonomousSystemName?: string | null
    platform?: string | null
    contact?: string | null
    bandwidthObserved: number
    familyId?: number | null
}

/**
 * A relay found by a search across all months (`/v1/search/relays`). The months are those in which the relay matched,
 * the other fields are from the latest of them.
 */
export interface RelaySearchResultDto {
    fingerprint: string
    nickname: string
    address: string
    autonomousSystemNumber?: number | null
    autonomousSystemName?: string | null
    firstMonth: string
    lastMonth: string
    /**
     * The day of the relay's latest server descriptor in the last month
     */
    day: string
    months: string[]
}

/**
 * A page of a relay search across all months (`/v1/search/relays`)
 */
export interface RelaySearchPageDto {
    relays: RelaySearchResultDto[]
    offset: number
    limit: number
    hasMore: boolean
}

export interface RelayIdentifierDto {
    fingerprint: string
    nickname: string
}

/**
 * A family of a month, as API v1 returns it (`/v1/families?month=`)
 */
export interface FamilyV1Dto {
    id: number
    members: RelayIdentifierDto[]
    autonomousSystems: AutonomousSystemDto[]
}

/**
 * A family as the family dialog shows it. Built from a [FamilyV1Dto] by `toFamilyIdentifier`.
 */
export interface RelayFamilyIdentifier {
    id: number
    memberCount: number
    nicknames: string
    autonomousSystems?: string
}

/**
 * Where an event comes from, shown with it as attribution (`/v1/events`)
 */
export interface RelayEventSourceDto {
    name: string
    url: string
    license?: string | null
    licenseUrl?: string | null
}

/**
 * An event that may explain unusual days in the number of relays (`/v1/events`)
 */
export interface RelayEventDto {
    id: string
    title: string
    from: string
    /**
     * The last day, null while the event lasts
     */
    to?: string | null
    countries: string[]
    links: string[]
    source: RelayEventSourceDto
}
