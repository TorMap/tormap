import {RelayLocationDto} from "../dto/relay";

/**
 * What the relay markers can be sized by
 */
export enum SizeMetric {
    ConsensusWeight = "consensusWeight",
    BandwidthObserved = "bandwidthObserved",
    Traffic = "traffic",
}

export interface SizeMetricOption {
    metric: SizeMetric
    label: string
    description: string
}

export const sizeMetricOptions: SizeMetricOption[] = [{
    metric: SizeMetric.ConsensusWeight,
    label: "Consensus weight",
    description: "The weight directory authorities assign to a relay. Tor clients use it to pick relays, so it shows how likely a relay is picked, not how much traffic it carried.",
}, {
    metric: SizeMetric.BandwidthObserved,
    label: "Observed bandwidth",
    description: "The bandwidth a relay reports it could sustain, from its latest server descriptor of the month. Self-reported capacity, not measured traffic.",
}, {
    metric: SizeMetric.Traffic,
    label: "Traffic",
    description: "The bytes a relay wrote on the selected day (UTC), as it reported in its extra-info descriptors. The latest day may not be complete yet.",
}]

/**
 * The value of a relay for a metric, undefined if the relay has none
 */
export function relayMetricValue(relay: RelayLocationDto, metric: SizeMetric): number | undefined {
    switch (metric) {
        case SizeMetric.ConsensusWeight:
            return relay.consensusWeight ?? undefined
        case SizeMetric.BandwidthObserved:
            return relay.observedBandwidth ?? undefined
        case SizeMetric.Traffic:
            return relay.writtenBytes ?? undefined
    }
}

/**
 * Whether any of the relays has a value for the metric, e.g. days before the traffic import have no traffic
 */
export const metricAvailable = (relays: RelayLocationDto[], metric: SizeMetric) =>
    relays.some(relay => relayMetricValue(relay, metric) !== undefined)

/**
 * The sum of a metric over relays, undefined if none of them has a value
 */
export function sumMetric(relays: RelayLocationDto[], metric: SizeMetric): number | undefined {
    let sum: number | undefined
    for (const relay of relays) {
        const value = relayMetricValue(relay, metric)
        if (value !== undefined) sum = (sum ?? 0) + value
    }
    return sum
}

const units = ["", "k", "M", "G", "T", "P", "E"]

function formatWithUnit(value: number, unit: string, base: number): string {
    let scaled = Math.max(value, 0)
    let index = 0
    while (scaled >= base && index < units.length - 1) {
        scaled /= base
        index++
    }
    const digits = scaled >= 100 || index === 0 ? 0 : scaled >= 10 ? 1 : 2
    return `${scaled.toFixed(digits)} ${units[index]}${unit}`
}

/**
 * Formats bytes per second as bits per second with a decimal prefix, e.g. 125000000 as "1.00 Gbit/s"
 */
export const formatBandwidth = (bytesPerSecond: number) => formatWithUnit(bytesPerSecond * 8, "bit/s", 1000)

/**
 * Formats bytes with a decimal prefix, e.g. 5200000000000000 as "5.20 PB"
 */
export const formatBytes = (bytes: number) => formatWithUnit(bytes, "B", 1000)

/**
 * Formats the value of a metric for people, e.g. a consensus weight without unit or a traffic in bytes
 */
export function formatMetric(value: number, metric: SizeMetric): string {
    switch (metric) {
        case SizeMetric.ConsensusWeight:
            return value.toLocaleString("en-US")
        case SizeMetric.BandwidthObserved:
            return formatBandwidth(value)
        case SizeMetric.Traffic:
            return formatBytes(value)
    }
}
