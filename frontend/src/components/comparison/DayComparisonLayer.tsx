import {useAtomValue, useSetAtom} from "jotai";
import {FunctionComponent, useEffect, useMemo, useState} from "react";

import {useDate} from "../../context/date-context";
import {useSettings} from "../../context/settings-context";
import {useSnackbar} from "../../context/snackbar-context";
import {RelayLocationDto} from "../../dto/relay";
import {SnackbarMessage} from "../../types/ui";
import {filterRelaysByFlags} from "../../util/aggregate-relays";
import {buildGroupChanges, diffRelays, orderDays} from "../../util/day-comparison";
import {buildDayComparisonLayer, ensureDayComparisonPane} from "../../util/day-comparison-layer";
import {loadDayRelays} from "../../util/day-relays";
import {dayRelaysAtom} from "../dialogs/relay/relay-details-atoms";
import {useMap} from "../leaflet/map";
import {dayComparisonAtom} from "./day-comparison-atoms";

/**
 * Loads the second day of a comparison and marks the relays that appeared, disappeared or moved compared to the
 * selected day. The relay type and flag settings apply to both days.
 */
export const DayComparisonLayer: FunctionComponent = () => {
    // App context
    const leafletMap = useMap()
    const {selectedDate, compareDate, setCompareDate} = useDate()
    const {settings} = useSettings()
    const {enqueueSnackbar} = useSnackbar()
    const dayRelays = useAtomValue(dayRelaysAtom)
    const setDayComparison = useSetAtom(dayComparisonAtom)

    // Component state
    const [compareRelays, setCompareRelays] = useState<{ day: string, relays: RelayLocationDto[] }>()

    useEffect(() => {
        if (!compareDate || compareRelays?.day === compareDate) return undefined
        let active = true
        // Shares the memory of recently loaded days, e.g. with timeline playback
        loadDayRelays(compareDate).then(loaded => {
            if (active) setCompareRelays({day: compareDate, relays: loaded.relays})
        }).catch(() => {
            if (!active) return
            enqueueSnackbar(SnackbarMessage.ComparisonFailed, {variant: "error"})
            setCompareDate(undefined)
        })
        return () => {
            active = false
        }
    }, [compareDate, compareRelays?.day, enqueueSnackbar, setCompareDate])

    const comparison = useMemo(() => {
        if (!compareDate || !selectedDate || compareRelays?.day !== compareDate || dayRelays?.day !== selectedDate) {
            return undefined
        }
        const {earlier, later} = orderDays(selectedDate, compareDate)
        const relaysOf = (day: string) => filterRelaysByFlags(
            day === selectedDate ? dayRelays.relays : compareRelays.relays,
            settings,
        )
        const before = relaysOf(earlier)
        const after = relaysOf(later)
        return {
            earlier,
            later,
            diff: diffRelays(before, after),
            countryChanges: buildGroupChanges(before, after, relay => relay.country || undefined),
            autonomousSystemChanges: buildGroupChanges(before, after, relay => relay.asNumber ?? undefined),
        }
    }, [compareDate, selectedDate, compareRelays, dayRelays, settings])

    useEffect(() => {
        setDayComparison(comparison)
    }, [comparison, setDayComparison])

    useEffect(() => {
        if (!comparison) return undefined
        ensureDayComparisonPane(leafletMap)
        const layer = buildDayComparisonLayer(comparison.diff, settings.relayTypeColors, comparison.earlier, comparison.later)
        leafletMap.addLayer(layer)
        return () => {
            leafletMap.removeLayer(layer)
        }
    }, [comparison, leafletMap, settings.relayTypeColors])

    return null
}
