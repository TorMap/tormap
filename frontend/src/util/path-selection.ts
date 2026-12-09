import {RelayLocationDto} from "../dto/relay";
import {RelayFlag} from "../types/relay";

/*
 Path selection like Tor clients do it (dir-spec 3.8.3 and path-spec 2.2): each relay is picked for a position (guard,
 middle, exit) with a probability proportional to its consensus weight times the bandwidth weight of the consensus for
 its flags in that position. Used by the simulated traffic animation, so it can only be as close to the real network as
 the data of the day: the bandwidth weights of the first consensus of the day and the relays the map knows.
 */

/**
 * The `bandwidth-weights` of a consensus, e.g. `{Wgg: 5869, Wmd: 0}`, as fractions of `scale` (10000)
 */
export interface BandwidthWeights {
    scale: number
    weights: Record<string, number>
}

export enum Position {
    Guard = "guard",
    Middle = "middle",
    Exit = "exit",
}

/**
 * The weight keys of dir-spec 3.8.3 for each position, by the relay's role: guard and exit (D), guard only (G), exit
 * only (E) or neither (M)
 */
const weightKeys: Record<Position, { D: string, G: string, E: string, M: string }> = {
    [Position.Guard]: {D: "Wgd", G: "Wgg", E: "Wge", M: "Wgm"},
    [Position.Middle]: {D: "Wmd", G: "Wmg", E: "Wme", M: "Wmm"},
    [Position.Exit]: {D: "Wed", G: "Weg", E: "Wee", M: "Wem"},
}

const has = (relay: RelayLocationDto, flag: RelayFlag) => relay.flags?.includes(flag) ?? false

/**
 * The weight of a relay for a position, 0 if clients would not pick it there.
 *
 * - Relays without the `Running` and `Valid` flags are never picked.
 * - Only relays with the `Guard` flag are guards, only relays with the `Exit` and without the `BadExit` flag are exits.
 *   A `BadExit` also does not count as exit for the bandwidth weights.
 * - The base is the consensus weight. Days without consensus weights fall back to the observed bandwidth.
 * - Without bandwidth weights (consensuses before 2010) every role counts fully, so only the consensus weight matters.
 */
export function positionWeight(relay: RelayLocationDto, position: Position, bandwidthWeights?: BandwidthWeights): number {
    if (!has(relay, RelayFlag.Running) || !has(relay, RelayFlag.Valid)) return 0
    const isGuard = has(relay, RelayFlag.Guard)
    const isExit = has(relay, RelayFlag.Exit) && !has(relay, RelayFlag.BadExit)
    if (position === Position.Guard && !isGuard) return 0
    if (position === Position.Exit && !isExit) return 0
    const base = relay.consensusWeight ?? relay.observedBandwidth ?? 0
    if (base <= 0) return 0
    if (!bandwidthWeights) return base
    const keys = weightKeys[position]
    const key = isGuard && isExit ? keys.D : isGuard ? keys.G : isExit ? keys.E : keys.M
    // A consensus that lacks a single weight treats it like the full share, as Tor does for missing weights
    const weight = bandwidthWeights.weights[key] ?? bandwidthWeights.scale
    return base * weight / bandwidthWeights.scale
}

/**
 * A pseudo random number generator (mulberry32) that returns numbers in [0, 1). A seed makes tests repeatable.
 */
export function createRandom(seed: number): () => number {
    let state = seed >>> 0
    return () => {
        state = (state + 0x6D2B79F5) >>> 0
        let t = state
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

/**
 * Picks items with a probability proportional to their weight, in O(log n) per pick
 */
export class WeightedSampler<T> {
    private readonly items: T[] = []
    private readonly cumulative: number[] = []
    readonly total: number

    constructor(items: T[], weightOf: (item: T) => number) {
        let total = 0
        items.forEach(item => {
            const weight = weightOf(item)
            if (!(weight > 0) || !Number.isFinite(weight)) return
            total += weight
            this.items.push(item)
            this.cumulative.push(total)
        })
        this.total = total
    }

    get size() {
        return this.items.length
    }

    /**
     * Returns a random item, undefined if no item has a weight
     */
    sample(random: () => number): T | undefined {
        if (this.items.length === 0) return undefined
        const target = random() * this.total
        let low = 0
        let high = this.cumulative.length - 1
        while (low < high) {
            const middle = (low + high) >>> 1
            if (this.cumulative[middle] > target) high = middle
            else low = middle + 1
        }
        return this.items[low]
    }
}

export interface Circuit {
    guard: RelayLocationDto
    middle: RelayLocationDto
    exit: RelayLocationDto
}

/**
 * The samplers of the three positions for the relays of a day
 */
export class PathSelector {
    readonly guards: WeightedSampler<RelayLocationDto>
    readonly middles: WeightedSampler<RelayLocationDto>
    readonly exits: WeightedSampler<RelayLocationDto>

    constructor(relays: RelayLocationDto[], bandwidthWeights?: BandwidthWeights) {
        this.guards = new WeightedSampler(relays, relay => positionWeight(relay, Position.Guard, bandwidthWeights))
        this.middles = new WeightedSampler(relays, relay => positionWeight(relay, Position.Middle, bandwidthWeights))
        this.exits = new WeightedSampler(relays, relay => positionWeight(relay, Position.Exit, bandwidthWeights))
    }

    /**
     * Builds a circuit like a Tor client: the exit first, then the guard and the middle, each different from and not
     * in the same family as the relays picked before (path-spec 2.2). Undefined if a position has no such relay after
     * a few tries.
     */
    sampleCircuit(random: () => number): Circuit | undefined {
        const exit = this.exits.sample(random)
        if (!exit) return undefined
        const guard = sampleExcluding(this.guards, random, [exit])
        if (!guard) return undefined
        const middle = sampleExcluding(this.middles, random, [exit, guard])
        if (!middle) return undefined
        return {guard, middle, exit}
    }
}

function sampleExcluding(
    sampler: WeightedSampler<RelayLocationDto>,
    random: () => number,
    excluded: RelayLocationDto[],
): RelayLocationDto | undefined {
    for (let attempt = 0; attempt < 20; attempt++) {
        const relay = sampler.sample(random)
        if (!relay) return undefined
        if (!excluded.some(other => related(relay, other))) return relay
    }
    return undefined
}

const related = (a: RelayLocationDto, b: RelayLocationDto) =>
    a.fingerprint === b.fingerprint || (a.familyId != null && a.familyId === b.familyId)

/**
 * The bytes per second the network relayed on the day: the traffic the relays reported (written bytes, as each byte
 * is written once per hop), or their observed bandwidth if there is no traffic for the day. Undefined without either.
 */
export function networkThroughput(relays: RelayLocationDto[]): { bytesPerSecond: number, measured: boolean } | undefined {
    let written = 0
    let hasTraffic = false
    let observed = 0
    relays.forEach(relay => {
        if (relay.writtenBytes != null) {
            written += relay.writtenBytes
            hasTraffic = true
        }
        observed += relay.observedBandwidth ?? 0
    })
    if (hasTraffic && written > 0) return {bytesPerSecond: written / 86400, measured: true}
    if (observed > 0) return {bytesPerSecond: observed, measured: false}
    return undefined
}

/**
 * Bytes per second of relayed traffic that one new animated circuit per second stands for
 */
export const bytesPerCircuit = 1_000_000_000

/**
 * How many circuits per second the animation starts for a throughput, at least one, capped so slow devices stay smooth
 */
export const circuitsPerSecond = (bytesPerSecond: number, cap: number) =>
    Math.min(cap, Math.max(1, bytesPerSecond / bytesPerCircuit))
