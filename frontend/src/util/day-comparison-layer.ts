import L, {circleMarker, LayerGroup, polyline} from "leaflet";

import {RelayLocationDto} from "../dto/relay";
import {RelayType} from "../types/relay";
import {getRelayType} from "./aggregate-relays";
import {RelayDiff} from "./day-comparison";

/**
 * The map pane of the comparison marks. It lies above the other relay layers, which are redrawn whenever a setting
 * changes, so the marks stay visible.
 */
export const dayComparisonPane = "dayComparison"

/**
 * How the marks of a comparison look. The legend draws the same shapes.
 */
export const dayComparisonMarkStyle = {
    appeared: {radius: 6, weight: 2, fill: true, fillOpacity: 0.55},
    disappeared: {radius: 6, weight: 2, fill: false, dashArray: "2 3"},
    moved: {radius: 4, weight: 2, fill: false},
    movedPath: {weight: 1.5, opacity: 0.7, dashArray: "4 4"},
} as const

const tooltipOf = (relay: RelayLocationDto, change: string) => () => {
    // A text node instead of a HTML string, so that relay-derived text is never interpreted as markup
    const content = document.createElement("div")
    content.textContent = `${relay.nickname || relay.fingerprint}: ${change}`
    return content
}

/**
 * Creates the pane of the comparison marks once
 */
export const ensureDayComparisonPane = (map: L.Map) => {
    if (!map.getPane(dayComparisonPane)) {
        // Above the overlay pane (400) with the relay markers, below markers and tooltips (600 and up)
        map.createPane(dayComparisonPane).style.zIndex = "450"
    }
}

/**
 * Returns a layer that marks the relays that appeared, disappeared or moved between two days, in the color of
 * their relay type
 * @param diff - The changes from the earlier to the later day
 * @param relayTypeColors - The color of each relay type
 * @param earlier - The earlier day, for the tooltips
 * @param later - The later day, for the tooltips
 */
export const buildDayComparisonLayer = (
    diff: RelayDiff,
    relayTypeColors: Record<RelayType, string>,
    earlier: string,
    later: string,
): LayerGroup => {
    const layer = new LayerGroup()
    const color = (relay: RelayLocationDto) => relayTypeColors[getRelayType(relay)]
    for (const {before, after} of diff.moved) {
        polyline([[before.lat, before.long], [after.lat, after.long]], {
            ...dayComparisonMarkStyle.movedPath,
            color: color(after),
            pane: dayComparisonPane,
            interactive: false,
        }).addTo(layer)
        circleMarker([after.lat, after.long], {...dayComparisonMarkStyle.moved, color: color(after), pane: dayComparisonPane})
            .bindTooltip(tooltipOf(after, `moved between ${earlier} and ${later}`), {direction: "top"})
            .addTo(layer)
    }
    for (const relay of diff.disappeared) {
        circleMarker([relay.lat, relay.long], {...dayComparisonMarkStyle.disappeared, color: color(relay), pane: dayComparisonPane})
            .bindTooltip(tooltipOf(relay, `on ${earlier}, gone on ${later}`), {direction: "top"})
            .addTo(layer)
    }
    for (const relay of diff.appeared) {
        circleMarker([relay.lat, relay.long], {...dayComparisonMarkStyle.appeared, color: color(relay), pane: dayComparisonPane})
            .bindTooltip(tooltipOf(relay, `new on ${later}, not on ${earlier}`), {direction: "top"})
            .addTo(layer)
    }
    return layer
}
