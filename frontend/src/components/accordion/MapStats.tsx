import {ExpandLess as ExpandLessIcon, ExpandMore as ExpandMoreIcon} from "@mui/icons-material";
import {
    Accordion,
    AccordionDetails,
    AccordionSummary,
    Box,
    Table,
    TableBody,
    TableCell,
    TableRow,
    Typography
} from "@mui/material";
import {FunctionComponent, ReactElement} from "react";

import {useSettings} from "../../context/settings-context";
import {useStatistics} from "../../context/statistics-context";
import {
    AutonomousSystemIcon,
    BandwidthIcon,
    EarthIcon,
    RelayFamilyIcon,
    RelayTypeIcon,
    TotalRelaysIcon,
    TrafficIcon
} from "../../types/icons";
import {RelayType} from "../../types/relay";
import {getFullCountryName} from "../../util/geojson";
import {formatBandwidth, formatBytes} from "../../util/relay-metrics";
import {useExpandedSections} from "./expanded-sections";

interface Props {
    /**
     * whether the statistics are expanded by default
     */
    defaultExpanded: boolean

    /**
     * elevation for material ui styling
     */
    elevation: number
}

/**
 * The Component showing statistics for rendered relays
 * @param settings - the App Settings
 */
export const MapStats: FunctionComponent<Props> = ({defaultExpanded, elevation}) => {
    // App context
    const {settings} = useSettings()
    const {statistics} = useStatistics()
    const sectionProps = useExpandedSections()

    // Construct the stats rows to display
    const rows: StatsRow[] = [
        {icon: <RelayTypeIcon relayType={RelayType.Exit}/>, title: "Exit relays", value: statistics.relayExitCount},
        {icon: <RelayTypeIcon relayType={RelayType.Guard}/>, title: "Guard relays", value: statistics.relayGuardCount},
        {icon: <RelayTypeIcon relayType={RelayType.Other}/>, title: "Other relays", value: statistics.relayOtherCount},
        {
            icon: TotalRelaysIcon,
            title: "Total relays",
            value: statistics.relayExitCount + statistics.relayGuardCount + statistics.relayOtherCount
        },
        {icon: RelayFamilyIcon, title: "Families", value: statistics.familyCount},
        {icon: EarthIcon, title: "Countries", value: statistics.countryCount},
        {icon: AutonomousSystemIcon, title: "AS", value: statistics.autonomousSystemCount},
    ]
    // Only shown when the backend provides them, older backends and days without traffic have none
    if (statistics.bandwidthObserved !== undefined) {
        rows.push({
            icon: BandwidthIcon,
            title: "Observed bandwidth",
            value: formatBandwidth(statistics.bandwidthObserved),
            tooltip: "The bandwidth the relays report they could sustain, summed. Self-reported capacity, not measured traffic.",
        })
    }
    if (statistics.writtenBytes !== undefined) {
        rows.push({
            icon: TrafficIcon,
            title: "Traffic",
            value: formatBytes(statistics.writtenBytes),
            tooltip: "The bytes the relays wrote on the selected day (UTC), as they reported in their extra-info descriptors. The latest day may not be complete yet.",
        })
    }

    return (
        <>
            <Accordion {...sectionProps("map-stats", defaultExpanded)} elevation={elevation}>
                <AccordionSummary
                    expandIcon={defaultExpanded ? <ExpandLessIcon/> : <ExpandMoreIcon/>}
                    aria-controls="map-stats-content"
                    id="map-stats-header"
                >
                    <Typography className={"heading"}>
                        Stats{settings.selectedFamily ? " for family" : null}
                        {settings.selectedAutonomousSystem ? ` for AS${settings.selectedAutonomousSystem}` : null}
                        {settings.selectedCountry ? " in " + getFullCountryName(settings.selectedCountry) : null}
                    </Typography>
                </AccordionSummary>
                <AccordionDetails>
                    <Table size={"small"}>
                        <TableBody>
                            {rows.map(statsRow =>
                                <TableRow key={statsRow.title} title={statsRow.tooltip}>
                                    <TableCell component="th" scope="row">
                                        <Box sx={{display: "flex", alignItems: "center", gap: 2}}>
                                            {statsRow.icon}
                                            <Typography>{statsRow.title}</Typography>
                                        </Box>
                                    </TableCell>
                                    <TableCell align={"right"}>
                                        {statsRow.value}
                                    </TableCell>
                                </TableRow>
                            )}
                        </TableBody>
                    </Table>
                </AccordionDetails>
            </Accordion>
        </>
    )
}

interface StatsRow {
    icon: ReactElement
    title: string
    value: string | number
    tooltip?: string
}
