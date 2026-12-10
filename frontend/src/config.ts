import {RelayFlag, RelayType} from "./types/relay";
import {CountryMetric, Settings} from "./types/settings";
import {SizeMetric} from "./util/relay-metrics";

export const backendApiUrl = import.meta.env.VITE_BACKEND_API_URL?.toString()

// Links to TorMap Lite, also for browsers without JavaScript (see plugins/lite-link.ts). Turn it off if the
// backend does not serve /lite/.
export const liteEnabled = import.meta.env.VITE_LITE_ENABLED === "true"

// Default settings, that are selected on page load
export const defaultSettings: Settings = {
    // Group relays by settings
    sortCountry: false,
    selectedCountry: undefined,
    sortFamily: false,
    selectedFamily: undefined,
    sortAutonomousSystem: false,
    selectedAutonomousSystem: undefined,
    aggregateCoordinates: false,
    heatMap: false,

    showCountryUsage: false,
    countryMetric: CountryMetric.Users,

    sizeByWeight: false,
    sizeMetric: SizeMetric.ConsensusWeight,
    topRelayCount: undefined,

    showTrafficAnimation: false,

    showRelayTypes: {
        [RelayType.Exit]: true,
        [RelayType.Guard]: true,
        [RelayType.Other]: true,
    },
    // Lowercase #rrggbb, as reported by <input type="color">
    relayTypeColors: {
        [RelayType.Exit]: "#ff4848",
        [RelayType.Guard]: "#ffd371",
        [RelayType.Other]: "#b78aff",
    },

    relaysMustHaveFlag: {
        [RelayFlag.Authority]: false,
        [RelayFlag.BadExit]: false,
        [RelayFlag.Exit]: false,
        [RelayFlag.Fast]: false,
        [RelayFlag.Guard]: false,
        [RelayFlag.HSDir]: false,
        [RelayFlag.Named]: false,
        [RelayFlag.NoEdConsensus]: false,
        [RelayFlag.Running]: false,
        [RelayFlag.Stable]: false,
        [RelayFlag.StaleDesc]: false,
        [RelayFlag.Sybil]: false,
        [RelayFlag.Unnamed]: false,
        [RelayFlag.Valid]: false,
        [RelayFlag.V2Dir]: false,
    },
}

// The time it takes before the tooltip is shown
export const tooltipTimeDelay = 750
