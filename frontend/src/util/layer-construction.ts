import {Feature, GeoJsonObject, GeometryObject} from "geojson";
import L, {
    CircleMarker,
    circleMarker,
    GeoJSON,
    Layer,
    LayerGroup,
    LeafletMouseEvent,
    PathOptions
} from "leaflet";

import {RelayLocationDto} from "../dto/relay";
import {RelayType} from "../types/relay";
import {Settings} from "../types/settings";
import {
    buildRelayCoordinatesMap,
    createLatLonKey,
    getRelayType,
    RelayGroupLocation,
    sortGroupCoordinatesMap
} from "./aggregate-relays";
import {CountryFeature, getUniqueCountryColor} from "./geojson";
import {HeatLatLngTuple, HeatLayer, heatLayer} from "./heat-layer";
import {formatMetric, relayMetricValue, SizeMetric, sizeMetricOptions} from "./relay-metrics";

/**
 * Returns a Layer with markers with size relative to number of relays on a coordinate.
 * @param latLonMap - The LatLonMap
 * @param onMarkerClick - Event handler for clicking on a marker
 */
export const buildAggregatedCoordinatesLayer = (
    latLonMap: Map<string, RelayLocationDto[]>,
    onMarkerClick: (e: LeafletMouseEvent) => void,
): LayerGroup => {
    const aggregatedCoordinatesLayer = new LayerGroup()
    latLonMap.forEach((relays, key) => {
        const coordinates = key.split(",")
        // skip if a coordinate has less than 4 relays
        if (relays.length < 4) return
        circleMarker(
            [+coordinates[0], +coordinates[1]],
            {
                radius: calcRadiusForValue(relays.length),
                color: "#ffffff",
                weight: .3,
                className: key
            }
        )
            .on("click", onMarkerClick)
            .addTo(aggregatedCoordinatesLayer)
    })
    return aggregatedCoordinatesLayer
}

/**
 * Returns a Layer with markers for each relay.
 * @param relayCoordinatesMap - The LatLonMap
 * @param singleColor - Whether all markers should have the same color
 * @param relayTypeColors - The marker color for each relay type
 * @param onMarkerClick - Event handler for clicking on a marker
 * @param sizeByWeight - Whether the marker size should be relative to the metric of the relays at a coordinate
 * @param topRelayCount - The number of heaviest relays the map is limited to, the shares are relative to them
 * @param metric - What the markers are sized by, the consensus weight by default
 */
export const buildRelayLayer = (
    relayCoordinatesMap: Map<string, RelayLocationDto[]>,
    singleColor: boolean,
    relayTypeColors: Record<RelayType, string>,
    onMarkerClick: (e: LeafletMouseEvent) => void,
    sizeByWeight = false,
    topRelayCount?: number,
    metric: SizeMetric = SizeMetric.ConsensusWeight,
): LayerGroup => {
    const layer = new LayerGroup()

    // The weight of all relays at each coordinate, only needed for sizing
    const weightByCoordinates = new Map<string, number>()
    let maxWeight = 0
    let totalWeight = 0
    if (sizeByWeight) {
        relayCoordinatesMap.forEach((relaysAtCoordinates, coordinatesKey) => {
            const weight = relaysAtCoordinates.reduce((sum, relay) => sum + (relayMetricValue(relay, metric) ?? 0), 0)
            weightByCoordinates.set(coordinatesKey, weight)
            maxWeight = Math.max(maxWeight, weight)
            totalWeight += weight
        })
    }
    // Without any value, e.g. for days without traffic, all markers keep their default size
    const useWeights = sizeByWeight && maxWeight > 0

    relayCoordinatesMap.forEach((relaysAtCoordinates, coordinatesKey) => {
        if (relaysAtCoordinates.length == 0) return

        const weight = useWeights ? weightByCoordinates.get(coordinatesKey) ?? 0 : undefined
        const radius = weight !== undefined ? calcRadiusForWeight(weight, maxWeight) : 1
        const {
            mostImportantRelay,
            marker
        } = addRelayMarker(relaysAtCoordinates, layer, singleColor, relayTypeColors, coordinatesKey, onMarkerClick, radius)

        const weightShare = weight !== undefined ? weight / totalWeight : undefined
        addRelayNicknameTooltip(relaysAtCoordinates, mostImportantRelay, marker, layer, radius, weightShare, topRelayCount, metric, weight);
    })
    return layer
}

function addRelayMarker(relaysAtCoordinates: RelayLocationDto[], targetLayer: LayerGroup, singleColor: boolean, relayTypeColors: Record<RelayType, string>, coordinatesKey: string, onMarkerClick: (e: LeafletMouseEvent) => void, radius: number) {
    let mostImportantRelay = relaysAtCoordinates[0]
    for (const relay of relaysAtCoordinates) {
        if (getRelayType(relay) === RelayType.Exit) {
            mostImportantRelay = relay
            break
        } else if (getRelayType(relay) === RelayType.Guard) {
            mostImportantRelay = relay
        }
    }
    const color = singleColor ? "#989898" : relayTypeColors[getRelayType(mostImportantRelay)]

    const marker = circleMarker(
        [mostImportantRelay.lat, mostImportantRelay.long],
        {
            radius: radius,
            className: coordinatesKey,
            color: color,
            weight: 3,
        },
    )
        .on("click", onMarkerClick)
        .addTo(targetLayer)
    return {mostImportantRelay, marker};
}

function addRelayNicknameTooltip(relays: RelayLocationDto[], mostImportantRelay: RelayLocationDto, marker: CircleMarker, targetLayer: LayerGroup, markerRadius = 1, weightShare?: number, topRelayCount?: number, metric = SizeMetric.ConsensusWeight, value?: number) {
    let tooltip = `${relays.length} relays`
    const maxNicknamesShownFully = 3
    if (relays.length <= maxNicknamesShownFully) {
        tooltip = relays.map(relay => relay.nickname).filter(name => !!name).join(", ") || tooltip
    }
    if (weightShare !== undefined) {
        // With a limit the share is relative to the shown relays, not to the whole network
        const label = sizeMetricOptions.find(option => option.metric === metric)?.label.toLowerCase() ?? "consensus weight"
        const total = topRelayCount !== undefined ? `of the top ${topRelayCount} ${label}` : `of the ${label}`
        // The consensus weight has no unit, the others are shown with theirs
        const absolute = metric !== SizeMetric.ConsensusWeight && value !== undefined ? `${formatMetric(value, metric)}, ` : ""
        tooltip += ` (${absolute}${formatWeightShare(weightShare)} ${total})`
    }

    const hoverRadius = Math.max(15, markerRadius);
    circleMarker(
        [mostImportantRelay.lat, mostImportantRelay.long],
        {
            radius: hoverRadius,
            fillOpacity: 0,
            fill: false,
            stroke: false,
        },
    )
        .on('mouseover', async function (this: L.Marker) {
            // A text node instead of a HTML string, so that relay-derived text is never interpreted as markup
            const content = document.createElement('div')
            content.textContent = tooltip
            marker.bindTooltip(content, {permanent: false, direction: 'top'}).openTooltip();
        })
        .on('mouseout', function (this: L.Marker) {
            marker.unbindTooltip();
        })
        .on("click", function (this: L.Marker) {
            marker.fire('click'); // Trigger the click event of the actual marker
        })
        .addTo(targetLayer)
}

/**
 * How the relays of a grouping (e.g. families or autonomous systems) are drawn and selected on the map
 */
export interface RelayGrouping {
    /**
     * The ID of the selected group, undefined if none is selected
     */
    selectedId: number | undefined

    /**
     * The color of the circles of a group
     */
    color: (groupId: number) => string

    /**
     * Selects a group, undefined clears the selection
     */
    select: (groupId: number | undefined) => void

    /**
     * Lets the user choose between several groups at a coordinate
     */
    openSelectionDialog: (groupIds: number[]) => void
}

/**
 * Returns a Layer with circles only for the selected group
 * @param groupMap - The relays of each group, e.g. a FamilyMap
 * @param grouping - How the groups are drawn and selected
 */
export const buildSelectedGroupLayer = (
    groupMap: Map<number, RelayLocationDto[]>,
    grouping: RelayGrouping,
): LayerGroup => {
    const groupLayer: LayerGroup = new LayerGroup()
    const selectedId = grouping.selectedId
    const group = selectedId !== undefined ? groupMap.get(selectedId) : undefined
    if (selectedId === undefined || !group) return groupLayer
    const latLonMap: Map<string, RelayLocationDto[]> = buildRelayCoordinatesMap(group)
    latLonMap.forEach((relays, key) => {
        const coordinates = key.split(",")
        circleMarker(
            [+coordinates[0], +coordinates[1]],
            {
                color: grouping.color(selectedId),
                radius: calcRadiusForValue(relays.length),
                fillOpacity: .2,
                weight: 1,
            },
        )
            .on("click", () => grouping.select(undefined))
            .addTo(groupLayer)
    })
    return groupLayer
}

/**
 * Returns a Layer with markers for groups with size relative to number of relays in given group on a coordinate. And scales groups size so there are no markers with same size
 * @param groupCoordinatesMap - The relays of each group at each coordinate, as built by buildGroupCoordinatesMap
 * @param grouping - How the groups are drawn and selected
 */
export const buildGroupCoordinatesLayer = (
    groupCoordinatesMap: Map<string, Map<number, RelayLocationDto[]>>,
    grouping: RelayGrouping,
): LayerGroup => {
    const groupLayer: LayerGroup = new LayerGroup()
    const sortedGroupCoordinatesMap: Map<string, RelayGroupLocation[]> = sortGroupCoordinatesMap(groupCoordinatesMap)
    sortedGroupCoordinatesMap.forEach((groupsAtLocation, location) => {
        const coordinates = location.split(",")
        const latLng: L.LatLngExpression = [+coordinates[0], +coordinates[1]]
        groupsAtLocation.forEach((groupLocation) => {
            const radius = calcRadiusForValue(groupLocation.relays.length + groupLocation.padding)
            let fillOpacity = .2

            // not selected
            if (grouping.selectedId !== undefined && grouping.selectedId !== groupLocation.groupId) {
                fillOpacity = 0
            }

            circleMarker(
                latLng,
                {
                    color: grouping.color(groupLocation.groupId),
                    radius: radius,
                    fillOpacity: fillOpacity,
                    weight: 1,
                    className: location,
                }
            )
                .on("click", () => onMultiGroupCircleClick(grouping, groupsAtLocation))
                .addTo(groupLayer)
        })
    })
    return groupLayer
}

const onMultiGroupCircleClick = (grouping: RelayGrouping, groupsAtLocation: RelayGroupLocation[]) => {
    if (grouping.selectedId) {
        grouping.select(undefined)
    } else if (groupsAtLocation.length === 1) {
        grouping.select(groupsAtLocation[0].groupId)
    } else {
        grouping.openSelectionDialog(groupsAtLocation.map(group => group.groupId))
    }
}

export const calculateFamilyColor = (familyId: number) => {
    const hue = (familyId % 8) * (360 / 8)
    const sat = "90%"
    return `hsl(${hue},${sat},60%)`
}

/**
 * There are many more autonomous systems than families at a coordinate, so they get more hues
 */
export const calculateAutonomousSystemColor = (asNumber: number) => {
    const hue = (asNumber % 12) * (360 / 12)
    return `hsl(${hue},75%,55%)`
}

export const buildRelayHeatmapLayer = (relays: RelayLocationDto[]): HeatLayer => {
    const coordinates = relays.map((relay): HeatLatLngTuple => [relay.lat, relay.long, 1])
    return heatLayer(coordinates, {
        radius: 25,
        max: 1,
        blur: 35,
        minOpacity: .55,
        gradient: {0.4: '#2e53dc', 0.65: '#c924ae', .75: '#ff4646', .83: "#ff0000"},
    })
}

/**
 * Returns a Layer with markers for each relay. Color is same for countries in same country.
 * @param countryMap - The CountryMap
 * @param settings - The app settings
 * @param onMarkerClick - Event handler for clicking on a marker
 */
export const buildRelayCountryLayer = (
    countryMap: Map<string, RelayLocationDto[]>,
    settings: Settings,
    onMarkerClick: (e: LeafletMouseEvent) => void,
): LayerGroup => {
    const countryLayer: LayerGroup = new LayerGroup()
    countryMap.forEach((country, key) => {
        const hue = getUniqueCountryColor(key) * 360 / 9
        country.forEach((relay) => {
            let sat = "90%"
            const radius = 1

            // not selected
            if (settings.selectedCountry !== undefined && settings.selectedCountry !== relay.country) sat = "0%"

            const color = `hsl(${hue},${sat},60%)`
            circleMarker(
                [relay.lat, relay.long],
                {
                    color: color,
                    radius: radius,
                    className: createLatLonKey(relay),
                }
            )
                .on("click", onMarkerClick)
                .addTo(countryLayer)
        })
    })
    return countryLayer
}

/**
 * Returns a Layer with all countries that contain relays
 * @param countryMap - The CountryMap
 * @param settings - The app settings
 * @param setSettingsCallback - The callback for changing settings
 * @param worldFeatures - The borders of all countries, see loadWorldFeatures
 */
export const buildCountryLayer = (
    countryMap: Map<string, RelayLocationDto[]>,
    settings: Settings,
    setSettingsCallback: (s: Settings) => void,
    worldFeatures: CountryFeature[]
): LayerGroup => {
    // style for countries
    const style = (feature: Feature<GeometryObject>): PathOptions => {
        if (settings.selectedCountry === feature.properties?.iso_a2) {
            return {
                fillColor: "rgba(255,255,255,0.7)",
                weight: .5,
            }
        } else {
            return {
                fillColor: "rgba(255,255,255,0.3)",
                weight: .5,
            }
        }
    }

    // draw countries according above style
    const filteredGeoData = new GeoJSON(undefined, {
        style: style as PathOptions,
        onEachFeature(feature: Feature<GeometryObject>, layer: Layer) {
            onEachCountry(feature, layer, settings, setSettingsCallback)
        }
    })
    worldFeatures.forEach(feature => {
        if (countryMap.has(feature.properties.iso_a2)) {
            filteredGeoData.addData(feature as GeoJsonObject)
        }
    })
    return filteredGeoData
}

/**
 * Helper for adding events to countries
 * @param feature - The GeoJSON-feature the event belongs to
 * @param layer - The layer the event is bound to
 * @param settings - The app settings
 * @param setSettingsCallback - The callback for changing settings
 */
const onEachCountry = (
    feature: Feature<GeometryObject>,
    layer: Layer,
    settings: Settings,
    setSettingsCallback: (s: Settings) => void
) => {
    layer.on({
        click: () => {
            if (feature.properties?.iso_a2 !== settings.selectedCountry)
                setSettingsCallback({...settings, selectedCountry: feature.properties?.iso_a2})
            else setSettingsCallback({...settings, selectedCountry: undefined})
        }
    });
}

/**
 * Formats the share of the displayed consensus weight, e.g. 0.0123 as "1.23%"
 */
export const formatWeightShare = (share: number): string =>
    share > 0 && share < 0.0001 ? "<0.01%" : `${(share * 100).toFixed(2)}%`

/**
 * Returns the radius of a marker whose relays have the given consensus weight. The area of the marker is relative to
 * the weight, so a relay with a quarter of the weight of the heaviest marker has half of its radius.
 * @param weight - The weight of the relays at a coordinate
 * @param maxWeight - The highest weight of all coordinates
 */
export const calcRadiusForWeight = (weight: number, maxWeight: number): number => {
    const minRadius = 2
    const maxRadius = 20
    if (maxWeight <= 0) return minRadius
    return minRadius + (maxRadius - minRadius) * Math.sqrt(Math.min(weight, maxWeight) / maxWeight)
}

/**
 * Maps a number of range x1 to y1 to the range x2 to y2
 */
const mapRange = (value: number, x1: number, y1: number, x2: number, y2: number): number => (value - x1) * (y2 - x2) / (y1 - x1) + x2;

/**
 * Returns a scaled value, for better scaling of markers
 * @param value
 */
const calcRadiusForValue = (value: number): number => {
    if (value < 10) return 10
    else if (value < 100) return mapRange(value, 10, 100, 10, 50)
    else if (value < 200) return mapRange(value, 100, 200, 50, 70)
    else if (value < 300) return mapRange(value, 200, 300, 70, 100)
    else return 100
}
