import {describe, expect, it} from "vitest";

import {makeRelay} from "../test/fixtures";
import {RelayFlag} from "../types/relay";
import {
    BandwidthWeights,
    circuitsPerSecond,
    createRandom,
    networkThroughput,
    PathSelector,
    Position,
    positionWeight,
    WeightedSampler
} from "./path-selection";

const running = [RelayFlag.Running, RelayFlag.Valid]
const guard = (overrides = {}) => makeRelay({flags: [...running, RelayFlag.Guard], consensusWeight: 1000, ...overrides})
const exit = (overrides = {}) => makeRelay({flags: [...running, RelayFlag.Exit], consensusWeight: 1000, ...overrides})
const middle = (overrides = {}) => makeRelay({flags: running, consensusWeight: 1000, ...overrides})
const guardExit = makeRelay({flags: [...running, RelayFlag.Guard, RelayFlag.Exit], consensusWeight: 1000})

// Shaped like the weights of a recent consensus: exits are scarce, so guards and middles do not use them
const weights: BandwidthWeights = {
    scale: 10000,
    weights: {Wgg: 6000, Wgd: 0, Wmg: 4000, Wmm: 10000, Wme: 0, Wmd: 0, Wee: 10000, Wed: 10000},
}

describe("positionWeight", () => {
    it("uses the bandwidth weight of the relay's flags for each position", () => {
        expect(positionWeight(guard(), Position.Guard, weights)).toBe(600)
        expect(positionWeight(guard(), Position.Middle, weights)).toBe(400)
        expect(positionWeight(middle(), Position.Middle, weights)).toBe(1000)
        expect(positionWeight(exit(), Position.Exit, weights)).toBe(1000)
        expect(positionWeight(exit(), Position.Middle, weights)).toBe(0)
        expect(positionWeight(guardExit, Position.Guard, weights)).toBe(0)
        expect(positionWeight(guardExit, Position.Exit, weights)).toBe(1000)
    })

    it("only picks guards as guard and exits as exit", () => {
        expect(positionWeight(middle(), Position.Guard, weights)).toBe(0)
        expect(positionWeight(middle(), Position.Exit, weights)).toBe(0)
        expect(positionWeight(guard(), Position.Exit, weights)).toBe(0)
    })

    it("never picks relays that are not running and valid, and bad exits not as exit", () => {
        expect(positionWeight(middle({flags: [RelayFlag.Valid]}), Position.Middle, weights)).toBe(0)
        expect(positionWeight(middle({flags: [RelayFlag.Running]}), Position.Middle, weights)).toBe(0)
        const badExit = exit({flags: [...running, RelayFlag.Exit, RelayFlag.BadExit]})
        expect(positionWeight(badExit, Position.Exit, weights)).toBe(0)
        // A bad exit counts like a middle relay
        expect(positionWeight(badExit, Position.Middle, weights)).toBe(1000)
    })

    it("uses the consensus weight alone without bandwidth weights, and the observed bandwidth without both", () => {
        expect(positionWeight(guard(), Position.Guard)).toBe(1000)
        expect(positionWeight(middle({consensusWeight: null, observedBandwidth: 70}), Position.Middle)).toBe(70)
        expect(positionWeight(middle({consensusWeight: null}), Position.Middle)).toBe(0)
    })
})

describe("WeightedSampler", () => {
    it("picks items in proportion to their weight", () => {
        const sampler = new WeightedSampler(["a", "b", "c", "never"], item => ({a: 1, b: 3, c: 6, never: 0})[item] ?? 0)
        const random = createRandom(42)
        const counts: Record<string, number> = {}
        for (let i = 0; i < 20000; i++) {
            const item = sampler.sample(random)!
            counts[item] = (counts[item] ?? 0) + 1
        }
        expect(counts.never).toBeUndefined()
        expect(counts.a / 20000).toBeCloseTo(0.1, 1)
        expect(counts.b / 20000).toBeCloseTo(0.3, 1)
        expect(counts.c / 20000).toBeCloseTo(0.6, 1)
    })

    it("returns nothing without weights", () => {
        expect(new WeightedSampler([1, 2], () => 0).sample(Math.random)).toBeUndefined()
        expect(new WeightedSampler([], () => 1).size).toBe(0)
    })

    it("repeats with the same seed", () => {
        const sampler = new WeightedSampler([1, 2, 3, 4], () => 1)
        const pick = (seed: number) => {
            const random = createRandom(seed)
            return [0, 1, 2, 3, 4].map(() => sampler.sample(random))
        }
        expect(pick(7)).toEqual(pick(7))
    })
})

describe("PathSelector", () => {
    it("builds circuits of a guard, a middle and an exit that differ and are not in one family", () => {
        const relays = [
            guard({familyId: 1}), guard(), middle(), middle({familyId: 1}), exit({familyId: 1}), exit(),
        ]
        const selector = new PathSelector(relays, weights)
        const random = createRandom(1)
        for (let i = 0; i < 500; i++) {
            const circuit = selector.sampleCircuit(random)!
            expect(circuit.guard.flags).toContain(RelayFlag.Guard)
            expect(circuit.exit.flags).toContain(RelayFlag.Exit)
            const relaysOfCircuit = [circuit.guard, circuit.middle, circuit.exit]
            expect(new Set(relaysOfCircuit.map(relay => relay.fingerprint)).size).toBe(3)
            const families = relaysOfCircuit.map(relay => relay.familyId).filter(id => id != null)
            expect(new Set(families).size).toBe(families.length)
        }
    })

    it("builds no circuit without exits", () => {
        expect(new PathSelector([guard(), middle()], weights).sampleCircuit(createRandom(1))).toBeUndefined()
    })

    it("stays fast with all relays of a day", () => {
        const relays = Array.from({length: 10000}, (_, i) => i % 3 === 0 ? guard() : i % 3 === 1 ? exit() : middle())
        const started = performance.now()
        const selector = new PathSelector(relays, weights)
        const random = createRandom(3)
        for (let i = 0; i < 10000; i++) selector.sampleCircuit(random)
        expect(performance.now() - started).toBeLessThan(1000)
    })
})

describe("traffic rate", () => {
    it("follows the reported traffic, else the observed bandwidth", () => {
        expect(networkThroughput([makeRelay({writtenBytes: 86400 * 10, observedBandwidth: 99})]))
            .toEqual({bytesPerSecond: 10, measured: true})
        expect(networkThroughput([makeRelay({observedBandwidth: 99})])).toEqual({bytesPerSecond: 99, measured: false})
        expect(networkThroughput([makeRelay()])).toBeUndefined()
    })

    it("starts at least one and at most the cap of circuits per second", () => {
        expect(circuitsPerSecond(0, 40)).toBe(1)
        expect(circuitsPerSecond(5_000_000_000, 40)).toBe(5)
        expect(circuitsPerSecond(60_000_000_000, 40)).toBe(40)
    })
})
