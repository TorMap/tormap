import {atom, useAtomValue, useSetAtom} from "jotai";
import {FunctionComponent, useEffect, useMemo, useState} from "react";

import {useDate} from "../../context/date-context";
import {useSettings} from "../../context/settings-context";
import {BandwidthWeightsDto, CountryUsageDto, RelayLocationDto} from "../../dto/relay";
import {RelayType} from "../../types/relay";
import {countryAnchor, CountryFeature, loadWorldFeatures} from "../../util/geojson";
import {
    circuitsPerSecond,
    createRandom,
    networkThroughput,
    PathSelector,
    WeightedSampler
} from "../../util/path-selection";
import {interpolate, LatLng, particleProgress, TrafficSimulation} from "../../util/traffic-animation";
import {backend} from "../../util/util";
import {playingAtom} from "../date/playback-atoms";
import {useMap} from "./map";

/**
 * At most this many circuits are started per second and on their way at once, so slow devices stay smooth
 */
const maxCircuitsPerSecond = 40
const maxParticles = 150

/**
 * What the traffic animation of the selected day is based on, shown in the settings
 */
export interface TrafficAnimationBasis {
    /**
     * Whether the consensus of the day had bandwidth weights (otherwise only the consensus weights are used)
     */
    bandwidthWeights: boolean
    /**
     * Whether circuits start in countries by the Tor user estimates (otherwise in countries with relays)
     */
    userEstimates: boolean
    /**
     * Whether the rate follows the traffic the relays reported (otherwise their observed bandwidth)
     */
    measuredTraffic: boolean
    circuitsPerSecond: number
}

/**
 * Set while the animation runs, undefined otherwise
 */
export const trafficAnimationBasisAtom = atom<TrafficAnimationBasis | undefined>(undefined)

/**
 * Whether the user asked the system for less motion, then the animation does not run
 */
export const prefersReducedMotion = () =>
    typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true

interface Props {
    /**
     * All relays of the selected day, independent of the map filters, because clients pick from the whole network
     */
    relays?: RelayLocationDto[]
}

/**
 * Animates simulated circuits from clients over guard and middle to exit relays, if enabled in the settings.
 * Has to be a child of the map.
 */
export const TrafficAnimationLayer: FunctionComponent<Props> = ({relays}) => {
    const map = useMap()
    const {settings} = useSettings()
    const {selectedDate} = useDate()
    const setBasis = useSetAtom(trafficAnimationBasisAtom)
    const [bandwidthWeights, setBandwidthWeights] = useState<{ day: string, weights?: BandwidthWeightsDto }>()
    const [usage, setUsage] = useState<{ day: string, usage: CountryUsageDto[] }>()
    const [worldFeatures, setWorldFeatures] = useState<CountryFeature[]>()
    // The timeline playback changes the day faster than circuits could cross the map
    const playing = useAtomValue(playingAtom)
    const enabled = settings.showTrafficAnimation && !playing && !prefersReducedMotion()

    // The bandwidth weights and user estimates of the day, both optional
    useEffect(() => {
        if (!enabled || !selectedDate) return
        let cancelled = false
        backend.get<BandwidthWeightsDto>(`/v1/days/${selectedDate}/bandwidth-weights`)
            .then(response => response.data?.weights ? response.data : undefined)
            .catch(() => undefined)
            .then(weights => {
                if (!cancelled) setBandwidthWeights({day: selectedDate, weights})
            })
        backend.get<CountryUsageDto[]>(`/v1/country-usage/${selectedDate}`)
            .then(response => Array.isArray(response.data) ? response.data : [])
            .catch(() => [])
            .then(dayUsage => {
                if (!cancelled) setUsage({day: selectedDate, usage: dayUsage})
            })
        return () => {
            cancelled = true
        }
    }, [enabled, selectedDate])

    // The countries are needed to place the clients
    useEffect(() => {
        if (!enabled || worldFeatures) return
        let cancelled = false
        loadWorldFeatures().then(features => {
            if (!cancelled) setWorldFeatures(features)
        }).catch(() => undefined)
        return () => {
            cancelled = true
        }
    }, [enabled, worldFeatures])

    const anchors = useMemo(() => {
        const result = new Map<string, LatLng>()
        worldFeatures?.forEach(feature => {
            const anchor = countryAnchor(feature)
            if (anchor) result.set(feature.properties.iso_a2, anchor)
        })
        return result
    }, [worldFeatures])

    // Everything the simulation needs, once the data of the selected day is there
    const simulation = useMemo(() => {
        if (!enabled || !relays || relays.length === 0 || anchors.size === 0) return undefined
        if (!bandwidthWeights || !usage || bandwidthWeights.day !== selectedDate || usage.day !== selectedDate) return undefined
        const weights = bandwidthWeights.weights
        const selector = new PathSelector(relays, weights ? {scale: weights.scale, weights: weights.weights} : undefined)
        // Clients start in countries by the user estimates, or in countries with relays on days without estimates
        const estimates = usage.usage.filter(entry => anchors.has(entry.country))
        const usersByCountry = new Map(estimates.map(entry => [entry.country, entry.users]))
        const countrySampler = estimates.length > 0
            ? new WeightedSampler([...usersByCountry.keys()], country => usersByCountry.get(country) ?? 0)
            : new WeightedSampler(
                [...new Set(relays.map(relay => relay.country))].filter(country => anchors.has(country)),
                () => 1,
            )
        const throughput = networkThroughput(relays)
        const rate = circuitsPerSecond(throughput?.bytesPerSecond ?? 0, maxCircuitsPerSecond)
        // Seeded by the day, so a day always starts with the same circuits
        const random = createRandom(Number(selectedDate.replaceAll("-", "")))
        const sampleClient = (next: () => number): LatLng | undefined => {
            const country = countrySampler.sample(next)
            const anchor = country ? anchors.get(country) : undefined
            // Spread the clients a little around the middle of the country
            return anchor ? [anchor[0] + (next() - 0.5) * 3, anchor[1] + (next() - 0.5) * 3] : undefined
        }
        return {
            engine: new TrafficSimulation(selector, sampleClient, random, rate, maxParticles),
            basis: {
                bandwidthWeights: weights !== undefined,
                userEstimates: estimates.length > 0,
                measuredTraffic: throughput?.measured ?? false,
                circuitsPerSecond: rate,
            },
        }
    }, [enabled, relays, anchors, bandwidthWeights, usage, selectedDate])

    useEffect(() => {
        setBasis(simulation?.basis)
        return () => setBasis(undefined)
    }, [simulation, setBasis])

    // Draws the circuits on a canvas above the relay markers, which ignores the mouse
    useEffect(() => {
        if (!simulation) return
        const container = map.getContainer()
        const canvas = document.createElement("canvas")
        canvas.setAttribute("aria-hidden", "true")
        canvas.dataset.testid = "traffic-animation"
        Object.assign(canvas.style, {position: "absolute", inset: "0", pointerEvents: "none", zIndex: "450"})
        container.appendChild(canvas)
        const context = canvas.getContext("2d")
        const resize = () => {
            const size = map.getSize()
            const ratio = window.devicePixelRatio || 1
            canvas.width = size.x * ratio
            canvas.height = size.y * ratio
            canvas.style.width = `${size.x}px`
            canvas.style.height = `${size.y}px`
            context?.setTransform(ratio, 0, 0, ratio, 0, 0)
        }
        resize()
        map.on("resize", resize)

        const hopColors = [
            settings.relayTypeColors[RelayType.Guard],
            settings.relayTypeColors[RelayType.Other],
            settings.relayTypeColors[RelayType.Exit],
        ]
        let frame: number | undefined
        const draw = (now: number) => {
            frame = undefined
            if (!context) return
            const size = map.getSize()
            context.clearRect(0, 0, size.x, size.y)
            simulation.engine.step(now).forEach(particle => {
                const state = particleProgress(now - particle.startedAt)
                if (!state) return
                const from = particle.points[state.hop]
                const to = particle.points[state.hop + 1]
                const head = map.latLngToContainerPoint(interpolate(from, to, state.progress))
                const tail = map.latLngToContainerPoint(interpolate(from, to, Math.max(0, state.progress - 0.25)))
                context.strokeStyle = hopColors[state.hop]
                context.fillStyle = hopColors[state.hop]
                context.globalAlpha = 0.5
                context.lineWidth = 1.5
                context.beginPath()
                context.moveTo(tail.x, tail.y)
                context.lineTo(head.x, head.y)
                context.stroke()
                context.globalAlpha = 0.9
                context.beginPath()
                context.arc(head.x, head.y, 2, 0, 2 * Math.PI)
                context.fill()
            })
            context.globalAlpha = 1
            schedule()
        }
        const schedule = () => {
            if (frame === undefined && !document.hidden) frame = requestAnimationFrame(draw)
        }
        // Paused while the page is hidden
        const onVisibilityChange = () => {
            if (document.hidden) {
                if (frame !== undefined) cancelAnimationFrame(frame)
                frame = undefined
                simulation.engine.pause()
            } else {
                schedule()
            }
        }
        document.addEventListener("visibilitychange", onVisibilityChange)
        schedule()
        return () => {
            if (frame !== undefined) cancelAnimationFrame(frame)
            document.removeEventListener("visibilitychange", onVisibilityChange)
            map.off("resize", resize)
            canvas.remove()
            simulation.engine.pause()
        }
    }, [map, simulation, settings.relayTypeColors])

    return null
}

export default TrafficAnimationLayer
