import type {Feature, GeometryObject} from "geojson";

import countryMeta from "../resources/country-meta.json";

/**
 * The name and map color of every country, from the Natural Earth data that `world.geo.json` was made from. The borders
 * only carry the country code and have coordinates rounded to 4 decimals (about 11 m), and they are loaded on demand.
 */
const countryMetaByIso = new Map<string, (typeof countryMeta)[number]>()
// Unknown countries (N. Cyprus, Somaliland, Kosovo) share the code "-99", the first one wins
countryMeta.forEach(country => {
    if (!countryMetaByIso.has(country.iso_a2)) countryMetaByIso.set(country.iso_a2, country)
})

/**
 * Returns a color for a country so that no touching countries have the same color
 * @param iso_a2 The ISO-3166-A2 Country code
 */
export function getUniqueCountryColor(iso_a2: string): number {
    return countryMetaByIso.get(iso_a2)?.mapcolor9 ?? 0
}

/**
 * Returns the name of a country with according country code
 * @param iso_a2 The ISO-3166-A2 Country code
 */
export function getFullCountryName(iso_a2: string): string {
    return countryMetaByIso.get(iso_a2)?.name ?? iso_a2
}

export type CountryFeature = Feature<GeometryObject, { iso_a2: string }>

let worldFeatures: Promise<CountryFeature[]> | undefined

/**
 * Loads the country borders on first use, as they are a separate chunk of the build. Later calls share the result.
 */
export function loadWorldFeatures(): Promise<CountryFeature[]> {
    worldFeatures ??= import("../resources/world.geo.json")
        .then(module => module.default.features as unknown as CountryFeature[])
        .catch(error => {
            // Allow a retry after a failed (network) load
            worldFeatures = undefined
            throw error
        })
    return worldFeatures
}

/**
 * A point inside the main area of a country, e.g. for drawing something that starts in the country: the centroid of
 * its largest polygon, so overseas territories (e.g. of France) and far islands do not pull it away. Undefined for a
 * feature without polygons.
 * @returns latitude and longitude
 */
export function countryAnchor(feature: CountryFeature): [number, number] | undefined {
    const geometry = feature.geometry
    const polygons = geometry.type === "Polygon"
        ? [geometry.coordinates]
        : geometry.type === "MultiPolygon" ? geometry.coordinates : []
    let best: { area: number, lat: number, lng: number } | undefined
    polygons.forEach(polygon => {
        const ring = polygon[0]
        if (!ring || ring.length < 3) return
        // Shoelace formula on longitude and latitude, good enough to compare areas and find a centroid
        let area = 0
        let lng = 0
        let lat = 0
        for (let i = 0; i < ring.length; i++) {
            const [x1, y1] = ring[i]
            const [x2, y2] = ring[(i + 1) % ring.length]
            const cross = x1 * y2 - x2 * y1
            area += cross
            lng += (x1 + x2) * cross
            lat += (y1 + y2) * cross
        }
        if (area === 0) return
        const centroid = {area: Math.abs(area / 2), lat: lat / (3 * area), lng: lng / (3 * area)}
        if (!best || centroid.area > best.area) best = centroid
    })
    return best ? [best.lat, best.lng] : undefined
}
