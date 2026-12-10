import {atom} from "jotai";

import {CountryStatisticsDto, CountryUsageDto} from "../../dto/relay";

export interface CountryUsage {
    /**
     * The day the estimates belong to
     */
    day: string

    /**
     * The estimates of the countries, empty if there are none for the day
     */
    usage: CountryUsageDto[]
}

/**
 * The estimated users per country of the selected day, set while the layer is shown. Shared with the settings.
 */
export const countryUsageAtom = atom<CountryUsage | undefined>(undefined)

export interface CountryStatistics {
    /**
     * The day the values were requested for
     */
    day: string

    /**
     * The population and internet users of the countries
     */
    statistics: CountryStatisticsDto[]
}

/**
 * The population and internet users for the selected day, set while a metric that needs them is shown
 */
export const countryStatisticsAtom = atom<CountryStatistics | undefined>(undefined)

/**
 * Whether the countries are colored right now, so that the settings only show the color scale while it explains the map
 */
export const countryLayerShownAtom = atom(false)
