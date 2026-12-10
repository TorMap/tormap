import {GeoJSON, Layer, PathOptions} from "leaflet";
import {Feature, GeoJsonObject, GeometryObject} from "geojson";

import {CountryStatisticsDto, CountryUsageDto} from "../dto/relay";
import {CountryMetric} from "../types/settings";
import {CountryFeature, getFullCountryName} from "./geojson";

/**
 * The name of the map pane of the country usage layer. It is placed below the relay markers.
 */
export const countryUsagePane = "countryUsage"
export const countryUsagePaneZIndex = 350

const lowColor = {hue: 250, saturation: 60, lightness: 30}
const highColor = {hue: 50, saturation: 95, lightness: 58}

/**
 * The fill of countries without data for the chosen metric
 */
export const noDataColor = "#9e9e9e"

function scaleColor(share: number): string {
    const t = Math.min(Math.max(Number.isFinite(share) ? share : 0, 0), 1)
    const mix = (low: number, high: number) => Math.round(low + (high - low) * t)
    return `hsl(${mix(lowColor.hue, highColor.hue)},${mix(lowColor.saturation, highColor.saturation)}%,${mix(lowColor.lightness, highColor.lightness)}%)`
}

/**
 * Returns the color for a number of users. The scale is logarithmic, because the number of users differs by orders of
 * magnitude between countries.
 * @param users - The estimated number of users of a country
 * @param maxUsers - The highest number of users of all countries
 */
export function usageColor(users: number, maxUsers: number): string {
    return scaleColor(maxUsers > 0 ? Math.log10(Math.max(users, 0) + 1) / Math.log10(maxUsers + 1) : 0)
}

/**
 * Returns the color of a ratio on a logarithmic scale from the smallest to the largest positive ratio of all countries.
 * Ratios like users per inhabitant can be far below 1, so unlike [usageColor] the scale starts at the smallest ratio.
 * @param value - The ratio of a country, 0 or less gets the lowest color
 * @param min - The smallest positive ratio of all countries
 * @param max - The largest ratio of all countries
 */
export function ratioColor(value: number, min: number, max: number): string {
    if (value <= 0 || min <= 0 || max <= 0) return scaleColor(0)
    if (max <= min) return scaleColor(1)
    return scaleColor((Math.log(value) - Math.log(min)) / (Math.log(max) - Math.log(min)))
}

/**
 * The CSS gradient from the color of low values to the color of high values
 */
export const usageColorGradient = `linear-gradient(to right, ${scaleColor(0)}, ${scaleColor(0.5)}, ${scaleColor(1)})`

/**
 * Formats a number of users with thousands separators, e.g. 12345 as "12,345"
 */
export const formatUsers = (users: number): string => users.toLocaleString("en-US")

/**
 * Formats a ratio with about three significant digits, e.g. 1234.5 as "1,235" and 0.01234 as "0.0123"
 */
export const formatRatio = (value: number): string =>
    value.toLocaleString("en-US", {maximumSignificantDigits: 3})

/**
 * Formats a population in millions for large countries, e.g. 84482267 as "84.5 million" and 11312 as "11,312"
 */
export const formatPopulation = (population: number): string => population >= 1_000_000
    ? `${(population / 1_000_000).toLocaleString("en-US", {maximumFractionDigits: 1})} million`
    : formatUsers(Math.round(population))

/**
 * Describes the estimate of a country as text, including the range if Tor Metrics provides one
 */
export function describeUsage(name: string, usage: CountryUsageDto): string {
    const range = usage.lower !== null && usage.lower !== undefined && usage.upper !== null && usage.upper !== undefined
        ? ` (probably between ${formatUsers(usage.lower)} and ${formatUsers(usage.upper)})`
        : ""
    return `${name}: about ${formatUsers(usage.users)} users${range}`
}

/**
 * How many per million inhabitants, undefined without a valid population
 */
export function perMillionInhabitants(count: number, population: number | null | undefined): number | undefined {
    if (!population || population <= 0 || count < 0) return undefined
    return count / population * 1_000_000
}

/**
 * The share of the internet users of a country that use Tor, in percent. Undefined without a valid population or
 * share of internet users.
 * @param users - The estimated Tor users
 * @param population - The population
 * @param internetUsersPercent - The share of the population using the internet, from 0 to 100
 */
export function shareOfInternetUsers(
    users: number,
    population: number | null | undefined,
    internetUsersPercent: number | null | undefined,
): number | undefined {
    if (!population || population <= 0 || !internetUsersPercent || internetUsersPercent <= 0 || users < 0) return undefined
    return users / (population * internetUsersPercent / 100) * 100
}

/**
 * Whether a metric needs the Tor user estimates of the day
 */
export const metricNeedsUsage = (metric: CountryMetric): boolean => metric !== CountryMetric.RelaysPerMillion

/**
 * Whether a metric needs the population of the countries
 */
export const metricNeedsStatistics = (metric: CountryMetric): boolean => metric !== CountryMetric.Users

/**
 * The labels of the low and high end of the color scale of a metric
 */
export const metricScaleLabels: Record<CountryMetric, [string, string]> = {
    [CountryMetric.Users]: ["few users", "many users"],
    [CountryMetric.UsersPerMillion]: ["few per inhabitant", "many per inhabitant"],
    [CountryMetric.UsersPerInternetUser]: ["small share", "large share"],
    [CountryMetric.RelaysPerMillion]: ["few per inhabitant", "many per inhabitant"],
}

/**
 * What a country without a value lacks, per metric
 */
const metricNoDataTexts: Record<CountryMetric, string> = {
    [CountryMetric.Users]: "no Tor user estimate",
    [CountryMetric.UsersPerMillion]: "no Tor user estimate or population",
    [CountryMetric.UsersPerInternetUser]: "no Tor user estimate or internet users",
    [CountryMetric.RelaysPerMillion]: "no population data",
}

/**
 * The value of a country for the chosen metric
 */
export interface CountryMetricValue {
    value: number
    /**
     * Plain text for the tooltip, including the country name
     */
    description: string
}

export interface CountryMetricInput {
    /**
     * The Tor user estimates of the day
     */
    usage?: CountryUsageDto[]
    /**
     * The population and internet users of the countries
     */
    statistics?: CountryStatisticsDto[]
    /**
     * The number of relays per country code
     */
    relayCounts?: Map<string, number>
}

/**
 * Counts relays per country code
 */
export function countRelaysPerCountry(relays: { country: string }[]): Map<string, number> {
    const counts = new Map<string, number>()
    relays.forEach(relay => counts.set(relay.country, (counts.get(relay.country) ?? 0) + 1))
    return counts
}

const year = (value: number | null | undefined) => value ? ` in ${value}` : ""

/**
 * Computes the metric for every country that has the data it needs. Countries that are missing have no data.
 */
export function computeCountryMetric(metric: CountryMetric, input: CountryMetricInput): Map<string, CountryMetricValue> {
    const result = new Map<string, CountryMetricValue>()
    const statisticsByCountry = new Map((input.statistics ?? []).map(entry => [entry.country, entry]))
    const name = (country: string) => getFullCountryName(country)

    if (metric === CountryMetric.RelaysPerMillion) {
        statisticsByCountry.forEach((statistics, country) => {
            const relays = input.relayCounts?.get(country) ?? 0
            const value = perMillionInhabitants(relays, statistics.population)
            if (value === undefined) return
            result.set(country, {
                value,
                description: `${name(country)}: ${formatRatio(value)} relays per million inhabitants (${formatUsers(relays)} relays, population ${formatPopulation(statistics.population!)}${year(statistics.populationYear)})`,
            })
        })
        return result
    }

    for (const usage of input.usage ?? []) {
        const country = usage.country
        if (metric === CountryMetric.Users) {
            result.set(country, {value: usage.users, description: describeUsage(name(country), usage)})
            continue
        }
        const statistics = statisticsByCountry.get(country)
        if (metric === CountryMetric.UsersPerMillion) {
            const value = perMillionInhabitants(usage.users, statistics?.population)
            if (value === undefined) continue
            result.set(country, {
                value,
                description: `${name(country)}: ${formatRatio(value)} Tor users per million inhabitants (about ${formatUsers(usage.users)} users, population ${formatPopulation(statistics!.population!)}${year(statistics!.populationYear)})`,
            })
        } else {
            const value = shareOfInternetUsers(usage.users, statistics?.population, statistics?.internetUsersPercent)
            if (value === undefined) continue
            const internetUsers = statistics!.population! * statistics!.internetUsersPercent! / 100
            result.set(country, {
                value,
                description: `${name(country)}: ${formatRatio(value)}% of internet users use Tor (about ${formatUsers(usage.users)} of ${formatPopulation(internetUsers)} internet users${year(statistics!.internetUsersYear)})`,
            })
        }
    }
    return result
}

/**
 * Returns the fill color of every country with a value, relative to the other countries
 */
export function metricColors(metric: CountryMetric, values: Map<string, CountryMetricValue>): Map<string, string> {
    const numbers = [...values.values()].map(entry => entry.value)
    const max = numbers.reduce((highest, value) => Math.max(highest, value), 0)
    const min = numbers.filter(value => value > 0).reduce((lowest, value) => Math.min(lowest, value), Infinity)
    return new Map([...values].map(([country, entry]) => [
        country,
        metric === CountryMetric.Users ? usageColor(entry.value, max) : ratioColor(entry.value, min, max),
    ]))
}

/**
 * Returns a layer that colors every country of the map by the metric. Countries without a value are drawn in
 * [noDataColor] and say so in their tooltip. Without any value the layer is empty.
 * @param metric - What the countries are colored by
 * @param values - The values, see computeCountryMetric
 * @param worldFeatures - The borders of all countries, see loadWorldFeatures
 */
export function buildCountryMetricLayer(
    metric: CountryMetric,
    values: Map<string, CountryMetricValue>,
    worldFeatures: CountryFeature[],
): GeoJSON {
    const colors = metricColors(metric, values)
    const noDataText = metricNoDataTexts[metric]

    const layer = new GeoJSON(undefined, {
        pane: countryUsagePane,
        style: ((feature: Feature<GeometryObject>) => {
            const color = colors.get(feature.properties?.iso_a2)
            return {
                fillColor: color ?? noDataColor,
                fillOpacity: color ? 0.6 : 0.3,
                color: "#ffffff",
                weight: 0.5,
            }
        }) as unknown as (feature?: Feature<GeometryObject>) => PathOptions,
        onEachFeature(feature: Feature<GeometryObject>, featureLayer: Layer) {
            const country: string = feature.properties?.iso_a2
            // A text node instead of a HTML string, so that nothing is interpreted as markup
            const content = document.createElement("div")
            content.textContent = values.get(country)?.description ?? `${getFullCountryName(country)}: ${noDataText}`
            featureLayer.bindTooltip(content, {sticky: true})
        },
    })
    if (values.size > 0) {
        // Areas without an ISO code (-99 in the map data) can not have values
        worldFeatures
            .filter(feature => /^[A-Z]{2}$/.test(feature.properties.iso_a2))
            .forEach(feature => layer.addData(feature as GeoJsonObject))
    }
    return layer
}
