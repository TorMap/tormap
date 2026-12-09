import {Close as CloseIcon} from "@mui/icons-material";
import {Box, IconButton, Paper, Typography} from "@mui/material";
import {useAtomValue} from "jotai";
import {FunctionComponent, ReactNode} from "react";

import {useDate} from "../../context/date-context";
import {RelayDiff} from "../../util/day-comparison";
import {dayComparisonMarkStyle} from "../../util/day-comparison-layer";
import {dayComparisonAtom} from "./day-comparison-atoms";

const markColor = "#d0d0d0"

const Mark: FunctionComponent<{ children: ReactNode }> = ({children}) => (
    <svg width={28} height={16} viewBox="0 0 28 16" aria-hidden="true" style={{flexShrink: 0}}>{children}</svg>
)

const legendRows: { label: string, mark: ReactNode, count: (diff: RelayDiff) => number }[] = [
    {
        label: "Appeared",
        mark: <circle
            cx={14} cy={8} r={dayComparisonMarkStyle.appeared.radius} stroke={markColor} fill={markColor}
            fillOpacity={dayComparisonMarkStyle.appeared.fillOpacity} strokeWidth={dayComparisonMarkStyle.appeared.weight}
        />,
        count: diff => diff.appeared.length,
    },
    {
        label: "Disappeared",
        mark: <circle
            cx={14} cy={8} r={dayComparisonMarkStyle.disappeared.radius} stroke={markColor} fill="none"
            strokeWidth={dayComparisonMarkStyle.disappeared.weight} strokeDasharray={dayComparisonMarkStyle.disappeared.dashArray}
        />,
        count: diff => diff.disappeared.length,
    },
    {
        label: "Moved",
        mark: <>
            <line
                x1={1} y1={14} x2={18} y2={6} stroke={markColor} strokeWidth={dayComparisonMarkStyle.movedPath.weight}
                strokeDasharray={dayComparisonMarkStyle.movedPath.dashArray}
            />
            <circle
                cx={21} cy={5} r={dayComparisonMarkStyle.moved.radius} stroke={markColor} fill="none"
                strokeWidth={dayComparisonMarkStyle.moved.weight}
            />
        </>,
        count: diff => diff.moved.length,
    },
]

/**
 * Explains the comparison marks on the map and closes the comparison. Shown on the map while two days are compared.
 */
export const DayComparisonLegend: FunctionComponent = () => {
    const {compareDate, setCompareDate} = useDate()
    const comparison = useAtomValue(dayComparisonAtom)
    if (!compareDate) return null

    return (
        <Paper
            elevation={8}
            role="region"
            aria-label="Comparison legend"
            sx={{
                position: "fixed",
                top: "10px",
                // Next to the zoom buttons of the map
                left: "56px",
                zIndex: 1000,
                py: 0.5,
                pl: 1.5,
                pr: 0.5,
                maxWidth: "calc(100vw - 72px)",
            }}
        >
            <Box sx={{display: "flex", alignItems: "center", gap: 1}}>
                <Typography variant="subtitle2" sx={{flexGrow: 1}}>
                    {comparison ? `${comparison.earlier} → ${comparison.later}` : `Loading ${compareDate}…`}
                </Typography>
                <IconButton size="small" aria-label="Stop comparing" onClick={() => setCompareDate(undefined)}>
                    <CloseIcon fontSize="small"/>
                </IconButton>
            </Box>
            {legendRows.map(row => (
                <Box key={row.label} sx={{display: "flex", alignItems: "center", gap: 1, pr: 1}}>
                    <Mark>{row.mark}</Mark>
                    <Typography variant="body2" sx={{flexGrow: 1}}>{row.label}</Typography>
                    <Typography variant="body2">{comparison ? row.count(comparison.diff) : ""}</Typography>
                </Box>
            ))}
            <Typography variant="caption" color="text.secondary" sx={{display: "block", pr: 1}}>
                Colors show the relay type
            </Typography>
        </Paper>
    )
}

export default DayComparisonLegend
