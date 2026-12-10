import {useAtom, useAtomValue, useSetAtom} from "jotai";
import {FunctionComponent, useCallback, useEffect, useMemo, useState} from "react";

import {useDate} from "../../context/date-context";
import {useSettings} from "../../context/settings-context";
import {useSnackbar} from "../../context/snackbar-context";
import {CountryStatisticsDto, CountryUsageDto} from "../../dto/relay";
import {SnackbarMessage} from "../../types/ui";
import {
    buildCountryMetricLayer,
    computeCountryMetric,
    countRelaysPerCountry,
    countryUsagePane,
    countryUsagePaneZIndex,
    metricNeedsStatistics,
    metricNeedsUsage,
} from "../../util/country-usage";
import {CountryFeature, loadWorldFeatures} from "../../util/geojson";
import {backend} from "../../util/util";
import {countryLayerShownAtom, countryStatisticsAtom, countryUsageAtom} from "./country-usage-atoms";
import {filteredRelaysAtom} from "./LeafletLayers";
import {useMap} from "./map";

/**
 * Loads a list of a day from the backend into an atom while `enabled`, and warns once if it fails.
 */
function useDayList<T>(
    enabled: boolean,
    day: string | undefined,
    path: string,
    set: (value: { day: string, list: T[] } | undefined) => void,
    unavailable: SnackbarMessage,
) {
    const {enqueueSnackbar} = useSnackbar()
    useEffect(() => {
        if (!enabled || !day) {
            set(undefined)
            return
        }
        let cancelled = false
        backend.get<T[]>(`${path}/${day}`).then(response => {
            if (cancelled) return
            // An older backend does not know the endpoint and a proxy may answer with something else
            set(Array.isArray(response.data) ? {day, list: response.data} : undefined)
        }).catch(() => {
            if (cancelled) return
            set(undefined)
            enqueueSnackbar(unavailable, {variant: "warning", key: unavailable})
        })
        return () => {
            cancelled = true
        }
    }, [enabled, day, path, set, unavailable, enqueueSnackbar])
}

/**
 * Colors the countries of the map by their Tor users or relays, as chosen in the settings.
 * Has to be a child of the map.
 */
export const CountryUsageLayer: FunctionComponent = () => {
    const map = useMap()
    const {settings} = useSettings()
    const {selectedDate} = useDate()
    const {enqueueSnackbar} = useSnackbar()
    const [countryUsage, setCountryUsage] = useAtom(countryUsageAtom)
    const [countryStatistics, setCountryStatistics] = useAtom(countryStatisticsAtom)
    const setLayerShown = useSetAtom(countryLayerShownAtom)
    const filteredRelays = useAtomValue(filteredRelaysAtom)
    const [worldFeatures, setWorldFeatures] = useState<CountryFeature[]>()
    const metric = settings.countryMetric
    const needsUsage = settings.showCountryUsage && metricNeedsUsage(metric)
    const needsStatistics = settings.showCountryUsage && metricNeedsStatistics(metric)

    // Load the estimates and the population of the selected day
    useDayList<CountryUsageDto>(
        needsUsage,
        selectedDate,
        "/v1/country-usage",
        useCallback((value?: { day: string, list: CountryUsageDto[] }) =>
            setCountryUsage(value && {day: value.day, usage: value.list}), [setCountryUsage]),
        SnackbarMessage.CountryUsageUnavailable,
    )
    useDayList<CountryStatisticsDto>(
        needsStatistics,
        selectedDate,
        "/v1/country-statistics",
        useCallback((value?: { day: string, list: CountryStatisticsDto[] }) =>
            setCountryStatistics(value && {day: value.day, statistics: value.list}), [setCountryStatistics]),
        SnackbarMessage.CountryStatisticsUnavailable,
    )

    // Load the country borders once the countries are colored, switching the setting again retries a failed load
    useEffect(() => {
        if (!settings.showCountryUsage || worldFeatures) return undefined
        let cancelled = false
        loadWorldFeatures().then(features => {
            if (!cancelled) setWorldFeatures(features)
        }).catch(() => {
            if (!cancelled) enqueueSnackbar(SnackbarMessage.CountryBordersFailed, {variant: "error"})
        })
        return () => {
            cancelled = true
        }
    }, [settings.showCountryUsage, worldFeatures, enqueueSnackbar])

    // Only relays per inhabitant depend on the relays, so other metrics are not recomputed when filters change
    const relayCounts = useMemo(
        () => needsStatistics && !needsUsage ? countRelaysPerCountry(filteredRelays) : undefined,
        [needsStatistics, needsUsage, filteredRelays],
    )

    const values = useMemo(() => {
        if (!settings.showCountryUsage) return undefined
        if (needsUsage && !countryUsage) return undefined
        if (needsStatistics && !countryStatistics) return undefined
        return computeCountryMetric(metric, {
            usage: countryUsage?.usage,
            statistics: countryStatistics?.statistics,
            relayCounts,
        })
    }, [settings.showCountryUsage, metric, needsUsage, needsStatistics, countryUsage, countryStatistics, relayCounts])

    // Draw the countries
    useEffect(() => {
        if (!values || values.size === 0 || !worldFeatures) return
        if (!map.getPane(countryUsagePane)) {
            map.createPane(countryUsagePane).style.zIndex = String(countryUsagePaneZIndex)
        }
        const layer = buildCountryMetricLayer(metric, values, worldFeatures).addTo(map)
        setLayerShown(true)
        return () => {
            layer.remove()
            setLayerShown(false)
        }
    }, [map, metric, values, worldFeatures, setLayerShown])

    return null
}

export default CountryUsageLayer
