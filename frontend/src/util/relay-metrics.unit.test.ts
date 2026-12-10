import {describe, expect, it} from "vitest";

import {makeRelay} from "../test/fixtures";
import {
    formatBandwidth,
    formatBytes,
    formatMetric,
    metricAvailable,
    relayMetricValue,
    SizeMetric,
    sumMetric
} from "./relay-metrics";

describe("relay metrics", () => {
    const relay = makeRelay({consensusWeight: 5, observedBandwidth: 1000, writtenBytes: 2000, readBytes: 1900})

    it("reads the value of each metric", () => {
        expect(relayMetricValue(relay, SizeMetric.ConsensusWeight)).toBe(5)
        expect(relayMetricValue(relay, SizeMetric.BandwidthObserved)).toBe(1000)
        expect(relayMetricValue(relay, SizeMetric.Traffic)).toBe(2000)
        expect(relayMetricValue(makeRelay({consensusWeight: null}), SizeMetric.ConsensusWeight)).toBeUndefined()
    })

    it("sums values and is undefined without any", () => {
        const relays = [relay, makeRelay({writtenBytes: 3000}), makeRelay()]
        expect(sumMetric(relays, SizeMetric.Traffic)).toBe(5000)
        expect(sumMetric([makeRelay()], SizeMetric.Traffic)).toBeUndefined()
        expect(sumMetric([], SizeMetric.BandwidthObserved)).toBeUndefined()
        expect(metricAvailable(relays, SizeMetric.Traffic)).toBe(true)
        expect(metricAvailable([makeRelay()], SizeMetric.Traffic)).toBe(false)
    })

    it("formats bandwidth in bits per second and traffic in bytes", () => {
        expect(formatBandwidth(125_000_000)).toBe("1.00 Gbit/s")
        expect(formatBandwidth(60_000_000_000)).toBe("480 Gbit/s")
        expect(formatBandwidth(0)).toBe("0 bit/s")
        expect(formatBytes(5_200_000_000_000_000)).toBe("5.20 PB")
        expect(formatBytes(999)).toBe("999 B")
        expect(formatBytes(12_345)).toBe("12.3 kB")
        expect(formatMetric(1234567, SizeMetric.ConsensusWeight)).toBe("1,234,567")
        expect(formatMetric(1000, SizeMetric.Traffic)).toBe("1.00 kB")
    })
})
