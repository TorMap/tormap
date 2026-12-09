import {Circuit, PathSelector} from "./path-selection";

/**
 * A point on the map, latitude and longitude
 */
export type LatLng = [number, number]

/**
 * One animated circuit: from the client over the guard and the middle to the exit
 */
export interface Particle {
    /**
     * The client, guard, middle and exit
     */
    points: [LatLng, LatLng, LatLng, LatLng]
    startedAt: number
}

/**
 * How long a circuit takes from the client to the exit, in milliseconds
 */
export const particleDuration = 3000

/**
 * Where a particle is after `elapsed` milliseconds: the hop it is on (0 to 2) and the progress on that hop (0 to 1).
 * Undefined once it reached the exit.
 */
export function particleProgress(elapsed: number): { hop: number, progress: number } | undefined {
    if (elapsed < 0 || elapsed >= particleDuration) return undefined
    const position = elapsed / particleDuration * 3
    const hop = Math.floor(position)
    return {hop, progress: position - hop}
}

/**
 * Interpolates between two points
 */
export const interpolate = (from: LatLng, to: LatLng, progress: number): LatLng =>
    [from[0] + (to[0] - from[0]) * progress, from[1] + (to[1] - from[1]) * progress]

/**
 * Starts circuits at a steady rate and keeps the ones that are still on their way. Independent of the map, so the
 * sampling can be tested without a browser.
 */
export class TrafficSimulation {
    private readonly particles: Particle[] = []
    private lastStep: number | undefined
    private pending = 0

    /**
     * @param selector - Picks the relays of a circuit
     * @param sampleClient - Picks where a circuit starts, undefined if there is no place to start from
     * @param random - The random numbers for all picks
     * @param circuitsPerSecond - How many circuits are started per second
     * @param maxParticles - At most this many circuits are on their way at the same time
     */
    constructor(
        private readonly selector: PathSelector,
        private readonly sampleClient: (random: () => number) => LatLng | undefined,
        private readonly random: () => number,
        private readonly circuitsPerSecond: number,
        private readonly maxParticles: number,
    ) {
    }

    /**
     * Advances the simulation to `now` (milliseconds) and returns the circuits on their way
     */
    step(now: number): readonly Particle[] {
        // A long pause, e.g. a hidden page, does not start a burst of circuits afterwards
        const elapsed = this.lastStep === undefined ? 0 : Math.min(now - this.lastStep, 250)
        this.lastStep = now
        while (this.particles.length > 0 && now - this.particles[0].startedAt >= particleDuration) {
            this.particles.shift()
        }
        this.pending += elapsed / 1000 * this.circuitsPerSecond
        // The small tolerance keeps rounding errors of the summed fractions from skipping a circuit
        while (this.pending >= 1 - 1e-9) {
            this.pending--
            if (this.particles.length >= this.maxParticles) continue
            const particle = this.startCircuit(now)
            if (particle) this.particles.push(particle)
        }
        return this.particles
    }

    /**
     * Forgets the time of the last step, e.g. after the animation was paused
     */
    pause() {
        this.lastStep = undefined
    }

    private startCircuit(now: number): Particle | undefined {
        const circuit: Circuit | undefined = this.selector.sampleCircuit(this.random)
        const client = this.sampleClient(this.random)
        if (!circuit || !client) return undefined
        return {
            points: [
                client,
                [circuit.guard.lat, circuit.guard.long],
                [circuit.middle.lat, circuit.middle.long],
                [circuit.exit.lat, circuit.exit.long],
            ],
            startedAt: now,
        }
    }
}
