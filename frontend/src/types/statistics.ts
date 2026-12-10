export interface Statistics {
    relayGuardCount: number
    relayExitCount: number
    relayOtherCount: number
    familyCount: number
    countryCount: number
    autonomousSystemCount: number
    /**
     * The summed observed bandwidth (bytes/s) of the relays, undefined if none of them has one
     */
    bandwidthObserved?: number
    /**
     * The bytes the relays wrote on the day, undefined if there is no traffic for the day
     */
    writtenBytes?: number
}
