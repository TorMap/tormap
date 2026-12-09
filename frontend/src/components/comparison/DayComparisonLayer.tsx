import {useAtomValue, useSetAtom} from "jotai";
import {FunctionComponent, useEffect, useMemo, useState} from "react";

import {useDate} from "../../context/date-context";
import {useSettings} from "../../context/settings-context";
import {useSnackbar} from "../../context/snackbar-context";
import {RelayLocationDto, RelayV1Dto} from "../../dto/relay";
import {SnackbarMessage} from "../../types/ui";
import {filterRelaysByFlags} from "../../util/aggregate-relays";
import {toRelayLocation} from "../../util/api-v1";
import {buildGroupChanges, diffRelays, orderDays} from "../../util/day-comparison";
import {buildDayComparisonLayer, ensureDayComparisonPane} from "../../util/day-comparison-layer";
import {backend} from "../../util/util";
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
        backend.get<RelayV1Dto[]>(`/v1/days/${compareDate}/relays`).then(response => {
            if (!active) return
            // A proxy may answer 200 with something else than the expected list
            if (!Array.isArray(response.data)) throw new Error("Unexpected response")
            setCompareRelays({day: compareDate, relays: response.data.map(toRelayLocation)})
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
