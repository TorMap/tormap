import {useSetAtom} from "jotai";
import React, {FunctionComponent, useCallback, useEffect, useState} from "react";

import {useDate} from "../../context/date-context";
import {useSnackbar} from "../../context/snackbar-context";
import {RelayLocationDto, RelayTrafficDto} from "../../dto/relay";
import {SnackbarMessage} from "../../types/ui";
import {startServiceWorker} from "../../pwa/register";
import {isOffline, offlineSnackbarKey, onceOnline, useOffline} from "../../util/online";
import {readPermalink, writePermalink} from "../../util/permalink";
import {withTraffic} from "../../util/api-v1";
import {backend} from "../../util/util";
import {clearDayRelays, DayRelays, loadDayRelays, loadedDayRelays, storeDayRelaysWithTraffic} from "../../util/day-relays";
import {dayRelaysAtom} from "../dialogs/relay/relay-details-atoms";
import {DayComparisonLayer} from "../comparison/DayComparisonLayer";
import {CachedDataChip} from "./CachedDataChip";
import {CountryUsageLayer} from "./CountryUsageLayer";
import {LeafletLayers} from "./LeafletLayers";
import {OfflineBasemap} from "./OfflineBasemap";
import {TrafficAnimationLayer} from "./TrafficAnimationLayer";
import {TimelineVideoLayer} from "./TimelineVideoLayer";
import {MapContainer, TileLayer, useMapEvents} from "./map";

import 'leaflet/dist/leaflet.css';

interface Props {
    /**
     * A variable callback whether the map is currently fetching a new date
     * @param b whether the map is currently fetching a new date
     */
    setIsLoading: (b: boolean) => void
}

/*
Variable needs to be outside component to keep track of the last selected date
This prevents the case that multiple dates get loaded and the last received date is displayed.
Instead, only the last selected date will be drawn.
 */
let latestRequestTimestamp: number | undefined = undefined

/** How long a day must stay selected before its traffic is requested */
const trafficDelayMillis = 300

/**
 * The traffic per relay of a day. It is optional: older backends and days before the traffic import have none.
 */
const loadDayTraffic = (day: string): Promise<RelayTrafficDto[] | undefined> =>
    backend.get<RelayTrafficDto[]>(`/v1/days/${day}/traffic`)
        .then(response => Array.isArray(response.data) ? response.data : undefined)
        .catch(() => undefined)

const defaultCenter: [number, number] = [30, 0]
const defaultZoom = 3

/**
 * Keeps the map position and zoom in the URL, so the current view can be shared
 */
const MapPermalink: FunctionComponent = () => {
    const map = useMapEvents({
        moveend: () => {
            const center = map.getCenter()
            writePermalink({lat: center.lat, lng: center.lng, zoom: map.getZoom()})
        }
    })
    return null
}

export const LeafletWorldMap: FunctionComponent<Props> = ({setIsLoading}) => {
    // Component state
    const [relays, setRelays] = useState<RelayLocationDto[]>()
    const setDayRelays = useSetAtom(dayRelaysAtom)
    const [relaysCachedAt, setRelaysCachedAt] = useState<string>()
    const [refreshDayCount, setRefreshDayCount] = useState<number>(0)

    // App context
    const {enqueueSnackbar, closeSnackbar} = useSnackbar();
    const {selectedDate} = useDate()
    const offline = useOffline()

    // The initial view is read once from the URL
    const [initialView] = useState(() => {
        const permalink = readPermalink()
        const center: [number, number] = permalink.lat !== undefined && permalink.lng !== undefined
            ? [permalink.lat, permalink.lng]
            : defaultCenter
        return {center, zoom: permalink.zoom ?? defaultZoom}
    })

    /**
     * Query all relays for the selected date whenever a new date is selected
     */
    useEffect(() => {
        if (!selectedDate) return
        const currentTimeStamp = Date.now()
        // The request may fail after this effect was cleaned up, then it must not wait for going online anymore
        let active = true
        let trafficTimer: ReturnType<typeof setTimeout> | undefined
        const show = (dayRelays: DayRelays) => {
            setRelays(dayRelays.relays)
            setDayRelays({day: selectedDate, relays: dayRelays.relays})
            setRelaysCachedAt(dayRelays.cachedAt)
            // The map does not wait for the traffic, it is added once it arrived. It is only requested when the day
            // stays selected for a moment, so the timeline playback does not download the traffic of every day.
            if (dayRelays.withTraffic) return
            trafficTimer = setTimeout(() => {
                loadDayTraffic(selectedDate).then(traffic => {
                    if (!active || currentTimeStamp !== latestRequestTimestamp || !traffic?.length) return
                    const relaysWithTraffic = withTraffic(dayRelays.relays, traffic)
                    storeDayRelaysWithTraffic(selectedDate, relaysWithTraffic)
                    setRelays(relaysWithTraffic)
                    setDayRelays({day: selectedDate, relays: relaysWithTraffic})
                })
            }, trafficDelayMillis)
        }
        // A preloaded day (e.g. while the timeline plays) is shown at once, without a loading animation
        const loaded = loadedDayRelays(selectedDate)
        if (loaded) {
            latestRequestTimestamp = currentTimeStamp
            setIsLoading(false)
            show(loaded)
            return () => {
                active = false
                clearTimeout(trafficTimer)
            }
        }
        let cancelOnlineRetry: (() => void) | undefined
        setIsLoading(true)
        loadDayRelays(selectedDate).then(dayRelays => {
            setIsLoading(false)
            if (currentTimeStamp === latestRequestTimestamp) show(dayRelays)
        }).catch(() => {
            setIsLoading(false)
            if (isOffline()) {
                if (!active) return
                enqueueSnackbar(SnackbarMessage.Offline, {key: offlineSnackbarKey, persist: true})
                cancelOnlineRetry = onceOnline(() => {
                    closeSnackbar(offlineSnackbarKey)
                    setRefreshDayCount(prev => prev + 1)
                })
                return
            }
            enqueueSnackbar(SnackbarMessage.ConnectionFailed, {variant: "error"})
        }).finally(startServiceWorker)
        latestRequestTimestamp = currentTimeStamp
        return () => {
            active = false
            clearTimeout(trafficTimer)
            cancelOnlineRetry?.()
        }
    }, [selectedDate, enqueueSnackbar, closeSnackbar, setIsLoading, refreshDayCount, setDayRelays])

    return (
        <>
            <MapContainer
                style={{
                    width: "100vw",
                    height: "100vh",
                    // Matches the water of the CARTO dark_all tiles, so the area around the tiles looks the same
                    backgroundColor: "#2c353c",
                    position: "fixed",
                }}
                center={initialView.center}
                zoom={initialView.zoom}
                minZoom={2}
                maxZoom={18}
                scrollWheelZoom={true}
                zoomSnap={1}
                zoomDelta={1}
                wheelPxPerZoomLevel={128}
                preferCanvas={true}
                attributionControl={false}
                maxBounds={[[-180, -360], [180, 360]]}
            >
                <MapPermalink/>
                <TimelineVideoLayer/>
                <CountryUsageLayer/>
                <TrafficAnimationLayer relays={relays}/>
                <React.StrictMode>
                    <LeafletLayers
                        relays={relays}
                        reloadSelectedDay={useCallback(() => {
                            clearDayRelays()
                            setRefreshDayCount(prev => prev + 1)
                        }, [])}
                    />
                    <DayComparisonLayer/>
                    {/* Offline, the tiles would only show what the browser still has cached, a patchwork */}
                    {offline
                        ? <OfflineBasemap/>
                        // CARTO's documented endpoint, the legacy {s}.basemaps.cartocdn.com/dark_all URLs return tiles in mismatched styles
                        : <TileLayer
                            maxZoom={19}
                            url="https://basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}{r}.png?key=cb1_2kmx_1_d709cb99db288b90b866bc72"
                            noWrap={true}
                        />
                    }
                </React.StrictMode>
            </MapContainer>
            <CachedDataChip cachedAt={relaysCachedAt}/>
        </>
    );
};

export default LeafletWorldMap
