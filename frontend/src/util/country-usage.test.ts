import {GeoJSON, Path, Tooltip} from "leaflet";
import {beforeAll, describe, expect, it} from "vitest";

import {CountryStatisticsDto, CountryUsageDto} from "../dto/relay";
import {CountryMetric} from "../types/settings";
import {
    buildCountryMetricLayer,
    computeCountryMetric,
    countRelaysPerCountry,
    describeUsage,
    formatPopulation,
    formatRatio,
    formatUsers,
    metricColors,
    noDataColor,
    perMillionInhabitants,
    ratioColor,
    shareOfInternetUsers,
    usageColor,
} from "./country-usage";
import {CountryFeature, loadWorldFeatures} from "./geojson";

const usage = (country: string, users: number, extra: Partial<CountryUsageDto> = {}): CountryUsageDto =>
    ({country, users, lower: null, upper: null, frac: 70, ...extra})

const statistics = (country: string, population: number | null, internetUsersPercent: number | null = null, year = 2023): CountryStatisticsDto =>
    ({country, population, populationYear: population ? year : null, internetUsersPercent, internetUsersYear: internetUsersPercent ? year : null})

const buildCountryUsageLayer = (entries: CountryUsageDto[], worldFeatures: CountryFeature[]) =>
    buildCountryMetricLayer(CountryMetric.Users, computeCountryMetric(CountryMetric.Users, {usage: entries}), worldFeatures)

const featureLayers = (layer: GeoJSON) => layer.getLayers() as Path[]
const countryOf = (path: Path) => (path as unknown as { feature: { properties: { iso_a2: string } } }).feature.properties.iso_a2

describe("usageColor", () => {
    const lightness = (color: string) => Number(/,(\d+)%\)$/.exec(color)?.[1])

    it("gets lighter with more users", () => {
        const colors = [0, 10, 1000, 100000, 1000000].map(users => lightness(usageColor(users, 1000000)))
        expect([...colors].sort((a, b) => a - b)).toEqual(colors)
        expect(new Set(colors).size).toBe(colors.length)
    })

    it("uses the extreme colors for no users and the maximum", () => {
        expect(usageColor(0, 1000)).toBe("hsl(250,60%,30%)")
        expect(usageColor(1000, 1000)).toBe("hsl(50,95%,58%)")
    })

    it("clamps and handles a missing maximum", () => {
        expect(usageColor(5000, 1000)).toBe(usageColor(1000, 1000))
        expect(usageColor(-5, 1000)).toBe(usageColor(0, 1000))
        expect(usageColor(10, 0)).toBe(usageColor(0, 1000))
    })
})

describe("describeUsage", () => {
    it("shows the estimate", () => {
        expect(describeUsage("Germany", usage("DE", 12345))).toBe("Germany: about 12,345 users")
    })

    it("shows the range if there is one", () => {
        expect(describeUsage("Germany", usage("DE", 1000, {lower: 800, upper: 1200})))
            .toBe("Germany: about 1,000 users (probably between 800 and 1,200)")
    })

    it("treats a range starting at 0 as a range", () => {
        expect(describeUsage("Chad", usage("TD", 0, {lower: 0, upper: 20})))
            .toBe("Chad: about 0 users (probably between 0 and 20)")
    })
})

describe("formatUsers", () => {
    it("adds thousands separators", () => {
        expect(formatUsers(1234567)).toBe("1,234,567")
    })
})

describe("buildCountryUsageLayer", () => {
    let worldFeatures: CountryFeature[]

    beforeAll(async () => {
        worldFeatures = await loadWorldFeatures()
    })

    it("draws all countries, those without an estimate as having no data", () => {
        const layer = buildCountryUsageLayer([usage("DE", 1000), usage("FR", 500)], worldFeatures)
        const paths = featureLayers(layer)
        expect(paths.length).toBe(worldFeatures.filter(feature => /^[A-Z]{2}$/.test(feature.properties.iso_a2)).length)
        const fill = Object.fromEntries(paths.map(path => [countryOf(path), path.options.fillColor]))
        expect(fill.DE).not.toBe(noDataColor)
        expect(fill.FR).not.toBe(noDataColor)
        expect(fill.US).toBe(noDataColor)
        const tooltip = paths.find(path => countryOf(path) === "US")!.getTooltip()!.getContent() as HTMLElement
        expect(tooltip.textContent).toBe("United States: no Tor user estimate")
    })

    it("leaves out areas without an ISO code", () => {
        const layer = buildCountryUsageLayer([usage("DE", 1000), usage("ZZ", 5), usage("AN", 1)], worldFeatures)
        expect(featureLayers(layer).map(countryOf)).not.toContain("-99")
        expect(featureLayers(layer).map(countryOf)).not.toContain("ZZ")
    })

    it("is empty without estimates", () => {
        expect(featureLayers(buildCountryUsageLayer([], worldFeatures))).toHaveLength(0)
    })

    it("colors countries relative to the highest estimate", () => {
        const layer = buildCountryUsageLayer([usage("DE", 100000), usage("FR", 10)], worldFeatures)
        const fill = Object.fromEntries(featureLayers(layer).map(path => [countryOf(path), path.options.fillColor]))
        expect(fill.DE).toBe(usageColor(100000, 100000))
        expect(fill.FR).toBe(usageColor(10, 100000))
        expect(fill.DE).not.toBe(fill.FR)
    })

    it("draws in the pane below the relay markers", () => {
        const layer = buildCountryUsageLayer([usage("DE", 1)], worldFeatures)
        expect(featureLayers(layer)[0].options.pane).toBe("countryUsage")
    })

    it("describes the estimate as plain text", () => {
        const layer = buildCountryUsageLayer([usage("DE", 1000, {lower: 900, upper: 1100})], worldFeatures)
        const tooltip = featureLayers(layer).find(path => countryOf(path) === "DE")!.getTooltip() as Tooltip
        const content = tooltip.getContent() as HTMLElement
        expect(content).toBeInstanceOf(HTMLElement)
        expect(content.textContent).toBe("Germany: about 1,000 users (probably between 900 and 1,100)")
        expect(content.children).toHaveLength(0)
    })
})

describe("per inhabitant calculations", () => {
    it("computes per million inhabitants", () => {
        expect(perMillionInhabitants(250, 5_000_000)).toBe(50)
        expect(perMillionInhabitants(0, 5_000_000)).toBe(0)
        expect(perMillionInhabitants(3, 500_000)).toBeCloseTo(6)
    })

    it("has no value without a valid population", () => {
        expect(perMillionInhabitants(250, null)).toBeUndefined()
        expect(perMillionInhabitants(250, undefined)).toBeUndefined()
        expect(perMillionInhabitants(250, 0)).toBeUndefined()
        expect(perMillionInhabitants(250, -1)).toBeUndefined()
        expect(perMillionInhabitants(-1, 1000)).toBeUndefined()
    })

    it("computes the share of internet users in percent", () => {
        // 10,000 Tor users of 80% of 1 million inhabitants = 800,000 internet users
        expect(shareOfInternetUsers(10_000, 1_000_000, 80)).toBeCloseTo(1.25)
        expect(shareOfInternetUsers(0, 1_000_000, 80)).toBe(0)
    })

    it("has no share without population or internet users", () => {
        expect(shareOfInternetUsers(10_000, null, 80)).toBeUndefined()
        expect(shareOfInternetUsers(10_000, 1_000_000, null)).toBeUndefined()
        expect(shareOfInternetUsers(10_000, 1_000_000, 0)).toBeUndefined()
    })

    it("counts relays per country", () => {
        expect(Object.fromEntries(countRelaysPerCountry([{country: "DE"}, {country: "FR"}, {country: "DE"}])))
            .toEqual({DE: 2, FR: 1})
    })

    it("formats ratios and populations", () => {
        expect(formatRatio(1234.5)).toBe("1,230")
        expect(formatRatio(0.012345)).toBe("0.0123")
        expect(formatPopulation(84_482_267)).toBe("84.5 million")
        expect(formatPopulation(11_312)).toBe("11,312")
    })
})

describe("computeCountryMetric", () => {
    const usageOfDay = [usage("DE", 200_000), usage("TV", 10), usage("KP", 5)]
    const statisticsOfYear = [statistics("DE", 80_000_000, 90), statistics("TV", 10_000), statistics("FR", 68_000_000, 85)]

    it("uses the estimates for Tor users", () => {
        const values = computeCountryMetric(CountryMetric.Users, {usage: usageOfDay})
        expect([...values.keys()]).toEqual(["DE", "TV", "KP"])
        expect(values.get("DE")!.value).toBe(200_000)
    })

    it("computes Tor users per million inhabitants, countries without population have no data", () => {
        const values = computeCountryMetric(CountryMetric.UsersPerMillion, {usage: usageOfDay, statistics: statisticsOfYear})
        expect(Object.fromEntries([...values].map(([country, entry]) => [country, entry.value]))).toEqual({DE: 2500, TV: 1000})
        expect(values.get("DE")!.description)
            .toBe("Germany: 2,500 Tor users per million inhabitants (about 200,000 users, population 80 million in 2023)")
    })

    it("computes Tor users as share of internet users, countries without internet users have no data", () => {
        const values = computeCountryMetric(CountryMetric.UsersPerInternetUser, {usage: usageOfDay, statistics: statisticsOfYear})
        expect([...values.keys()]).toEqual(["DE"])
        expect(values.get("DE")!.value).toBeCloseTo(200_000 / 72_000_000 * 100)
        expect(values.get("DE")!.description)
            .toBe("Germany: 0.278% of internet users use Tor (about 200,000 of 72 million internet users in 2023)")
    })

    it("computes relays per million inhabitants, also for countries without relays", () => {
        const values = computeCountryMetric(CountryMetric.RelaysPerMillion, {
            statistics: statisticsOfYear,
            relayCounts: new Map([["DE", 1600], ["KP", 1]]),
        })
        expect(Object.fromEntries([...values].map(([country, entry]) => [country, entry.value]))).toEqual({DE: 20, TV: 0, FR: 0})
        expect(values.get("DE")!.description)
            .toBe("Germany: 20 relays per million inhabitants (1,600 relays, population 80 million in 2023)")
    })

    it("has no values without the data", () => {
        expect(computeCountryMetric(CountryMetric.UsersPerMillion, {usage: usageOfDay}).size).toBe(0)
        expect(computeCountryMetric(CountryMetric.RelaysPerMillion, {relayCounts: new Map([["DE", 1]])}).size).toBe(0)
    })
})

describe("metric colors", () => {
    it("colors ratios on a logarithmic scale from the smallest to the largest", () => {
        expect(ratioColor(0.01, 0.01, 100)).toBe("hsl(250,60%,30%)")
        expect(ratioColor(100, 0.01, 100)).toBe("hsl(50,95%,58%)")
        // 1 is halfway between 0.01 and 100 on a logarithmic scale
        expect(ratioColor(1, 0.01, 100)).toBe("hsl(150,78%,44%)")
        expect(ratioColor(0, 0.01, 100)).toBe(ratioColor(0.01, 0.01, 100))
        expect(ratioColor(5, 5, 5)).toBe("hsl(50,95%,58%)")
    })

    it("uses the user scale for Tor users and the ratio scale otherwise", () => {
        const values = new Map([["DE", {value: 1000, description: ""}], ["FR", {value: 10, description: ""}], ["TV", {value: 0, description: ""}]])
        const users = metricColors(CountryMetric.Users, values)
        expect(users.get("FR")).toBe(usageColor(10, 1000))
        const ratios = metricColors(CountryMetric.RelaysPerMillion, values)
        expect(ratios.get("FR")).toBe("hsl(250,60%,30%)")
        expect(ratios.get("DE")).toBe("hsl(50,95%,58%)")
        expect(ratios.get("TV")).toBe("hsl(250,60%,30%)")
    })
})
