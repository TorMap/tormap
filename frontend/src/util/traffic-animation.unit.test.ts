import {describe, expect, it} from "vitest";

import {makeRelay} from "../test/fixtures";
import {RelayFlag} from "../types/relay";
import {createRandom, PathSelector} from "./path-selection";
import {interpolate, particleDuration, particleProgress, TrafficSimulation} from "./traffic-animation";

const running = [RelayFlag.Running, RelayFlag.Valid]
const relays = [
    makeRelay({flags: [...running, RelayFlag.Guard], consensusWeight: 1, lat: 1, long: 1}),
    makeRelay({flags: running, consensusWeight: 1, lat: 2, long: 2}),
    makeRelay({flags: [...running, RelayFlag.Exit], consensusWeight: 1, lat: 3, long: 3}),
]

const simulation = (rate: number, max = 1000) =>
    new TrafficSimulation(new PathSelector(relays), () => [0, 0], createRandom(1), rate, max)

describe("TrafficSimulation", () => {
    it("starts circuits at the given rate from the client over guard and middle to the exit", () => {
        const engine = simulation(10)
        engine.step(0)
        let particles = engine.step(100)
        for (let now = 200; now <= 1000; now += 100) particles = engine.step(now)
        expect(particles.length).toBe(10)
        expect(particles[0].points).toEqual([[0, 0], [1, 1], [2, 2], [3, 3]])
    })

    it("drops circuits that reached the exit", () => {
        const engine = simulation(10)
        for (let now = 0; now <= 1000; now += 100) engine.step(now)
        for (let now = 1100; now <= 1000 + particleDuration; now += 100) engine.step(now)
        // Only the circuits of the last 3 seconds are left
        expect(engine.step(1000 + particleDuration + 100).every(particle =>
            1000 + particleDuration + 100 - particle.startedAt < particleDuration)).toBe(true)
    })

    it("keeps at most the maximum number of circuits", () => {
        const engine = simulation(1000, 20)
        for (let now = 0; now <= 2000; now += 100) engine.step(now)
        expect(engine.step(2100).length).toBe(20)
    })

    it("does not start a burst after a pause", () => {
        const engine = simulation(10)
        engine.step(0)
        expect(engine.step(60_000).length).toBeLessThanOrEqual(3)
        engine.pause()
        expect(engine.step(120_000).length).toBeLessThanOrEqual(3)
    })

    it("starts nothing without a place for the clients", () => {
        const engine = new TrafficSimulation(new PathSelector(relays), () => undefined, createRandom(1), 10, 100)
        engine.step(0)
        expect(engine.step(200).length).toBe(0)
    })
})

describe("particle progress", () => {
    it("moves over three hops and ends at the exit", () => {
        expect(particleProgress(0)).toEqual({hop: 0, progress: 0})
        expect(particleProgress(particleDuration / 2)).toEqual({hop: 1, progress: 0.5})
        expect(particleProgress(particleDuration)).toBeUndefined()
        expect(particleProgress(-1)).toBeUndefined()
        expect(interpolate([0, 0], [10, 20], 0.5)).toEqual([5, 10])
    })
})
