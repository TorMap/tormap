import {CompareArrows as CompareArrowsIcon, ExpandMore as ExpandMoreIcon} from "@mui/icons-material";
import {
    Accordion,
    AccordionDetails,
    AccordionSummary,
    Box,
    Button,
    Chip,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    Typography,
} from "@mui/material";
import {DatePicker, LocalizationProvider} from "@mui/x-date-pickers";
import {AdapterDateFns} from "@mui/x-date-pickers/AdapterDateFns";
import {format, isValid, parseISO} from "date-fns";
import {enCA} from "date-fns/locale";
import {useAtomValue} from "jotai";
import {FunctionComponent, useEffect, useMemo, useState} from "react";

import {useDate} from "../../context/date-context";
import {AutonomousSystemDto} from "../../dto/relay";
import {monthOfDay} from "../../util/api-v1";
import {
    ComparisonPreset,
    findPresetDay,
    formatPercentChange,
    formatSigned,
    GroupChange,
} from "../../util/day-comparison";
import {getFullCountryName} from "../../util/geojson";
import {backend} from "../../util/util";
import {dayComparisonAtom} from "./day-comparison-atoms";

interface Props {
    /**
     * elevation for material ui styling
     */
    elevation: number
}

// The tables show the biggest changes first, the rest only on request
const collapsedRowCount = 5

/**
 * Lets the user pick a second day and shows how relay counts and consensus weight changed per country and
 * autonomous system
 */
export const DayComparisonPanel: FunctionComponent<Props> = ({elevation}) => {
    // App context
    const {selectedDate, availableDays, compareDate, setCompareDate} = useDate()
    const comparison = useAtomValue(dayComparisonAtom)

    // The field keeps what the user is typing, like the date field of the selected day
    const [inputValue, setInputValue] = useState<Date | null>(() => compareDate ? parseISO(compareDate) : null)
    const [syncedCompareDate, setSyncedCompareDate] = useState(compareDate)
    if (syncedCompareDate !== compareDate) {
        setSyncedCompareDate(compareDate)
        setInputValue(compareDate ? parseISO(compareDate) : null)
    }

    const availableDaySet = useMemo(() => new Set(availableDays), [availableDays])
    const handleDateChange = (date: Date | null) => {
        setInputValue(date)
        if (date && isValid(date)) {
            const day = format(date, "yyyy-MM-dd")
            if (availableDaySet.has(day) && day !== selectedDate) setCompareDate(day)
        }
    }

    const presets = selectedDate
        ? Object.values(ComparisonPreset).map(preset => ({preset, day: findPresetDay(selectedDate, preset, availableDays)}))
        : []

    return (
        <Accordion elevation={elevation} defaultExpanded={!!compareDate}>
            <AccordionSummary
                expandIcon={<ExpandMoreIcon/>}
                aria-controls="day-comparison-content"
                id="day-comparison-header"
            >
                <Box sx={{display: "flex", alignItems: "center", gap: 1}}>
                    <CompareArrowsIcon/>
                    <Typography>Compare days</Typography>
                </Box>
            </AccordionSummary>
            <AccordionDetails id="day-comparison-content" sx={{padding: "0px 16px 20px 16px"}}>
                <Typography variant="body2" color="text.secondary" sx={{mb: 1}}>
                    Marks the relays that appeared, disappeared or moved between {selectedDate ?? "the selected day"} and
                    a second day.
                </Typography>
                <Box sx={{display: "flex", flexWrap: "wrap", gap: 1, mb: 2}}>
                    {presets.map(({preset, day}) => (
                        <Chip
                            key={preset}
                            label={preset}
                            size="small"
                            disabled={!day}
                            color={day && day === compareDate ? "primary" : "default"}
                            onClick={() => day && setCompareDate(day)}
                        />
                    ))}
                </Box>
                <LocalizationProvider dateAdapter={AdapterDateFns} adapterLocale={enCA}>
                    <DatePicker
                        label="Compare with"
                        value={inputValue}
                        format={"yyyy-MM-dd"}
                        onChange={handleDateChange}
                        onAccept={handleDateChange}
                        minDate={availableDays.length ? parseISO(availableDays[0]) : undefined}
                        maxDate={availableDays.length ? parseISO(availableDays[availableDays.length - 1]) : undefined}
                        shouldDisableDate={date => {
                            const day = format(date, "yyyy-MM-dd")
                            return !availableDaySet.has(day) || day === selectedDate
                        }}
                        views={["year", "month", "day"]}
                        slotProps={{
                            textField: {
                                size: "small",
                                fullWidth: true,
                                onBlur: () => setInputValue(compareDate ? parseISO(compareDate) : null),
                            },
                        }}
                    />
                </LocalizationProvider>
                {compareDate ? (
                    <>
                        {comparison ? <ComparisonResults/> : (
                            <Typography variant="body2" sx={{mt: 2}}>Loading {compareDate}…</Typography>
                        )}
                        <Button sx={{mt: 2}} variant="outlined" fullWidth onClick={() => setCompareDate(undefined)}>
                            Stop comparing
                        </Button>
                    </>
                ) : null}
            </AccordionDetails>
        </Accordion>
    )
}

const ComparisonResults: FunctionComponent = () => {
    const comparison = useAtomValue(dayComparisonAtom)!
    const month = monthOfDay(comparison.later)

    // The names of the autonomous systems, once per month. Without them the table shows the numbers only.
    const [names, setNames] = useState<{ month: string, byNumber: Map<number, string> }>()
    useEffect(() => {
        if (names?.month === month) return undefined
        let isCancelled = false
        backend.get<AutonomousSystemDto[]>(`/v1/autonomous-systems/${month}`).then(response => {
            if (isCancelled || !Array.isArray(response.data)) return
            const byNumber = new Map<number, string>()
            response.data.forEach(autonomousSystem => {
                if (autonomousSystem.name) byNumber.set(autonomousSystem.number, autonomousSystem.name)
            })
            setNames({month, byNumber})
        }).catch(() => undefined)
        return () => {
            isCancelled = true
        }
    }, [month, names?.month])

    const {diff} = comparison
    return (
        <Box sx={{mt: 2}}>
            <Typography variant="subtitle2">
                From {comparison.earlier} to {comparison.later}
            </Typography>
            <Typography variant="body2" sx={{mb: 1}}>
                {diff.appeared.length} appeared, {diff.disappeared.length} disappeared, {diff.moved.length} moved,
                {" "}{diff.unchangedCount} unchanged
            </Typography>
            <ChangeTable
                title="Countries"
                changes={comparison.countryChanges}
                label={country => getFullCountryName(country) || country}
            />
            <ChangeTable
                title="Autonomous systems"
                changes={comparison.autonomousSystemChanges}
                label={asNumber => {
                    const name = names?.month === month ? names.byNumber.get(asNumber) : undefined
                    return name ? `AS${asNumber} ${name}` : `AS${asNumber}`
                }}
            />
        </Box>
    )
}

interface ChangeTableProps<K> {
    title: string
    changes: GroupChange<K>[]
    label: (key: K) => string
}

const ChangeTable = <K extends string | number>({title, changes, label}: ChangeTableProps<K>) => {
    const [expanded, setExpanded] = useState(false)
    const rows = expanded ? changes : changes.slice(0, collapsedRowCount)
    return (
        <Box sx={{mt: 1}}>
            <Table size="small" aria-label={`Changes per ${title.toLowerCase()}`}>
                <TableHead>
                    <TableRow>
                        <TableCell sx={{pl: 0}}>{title}</TableCell>
                        <TableCell align="right">Relays</TableCell>
                        <TableCell align="right" sx={{pr: 0}} title="Change of the consensus weight">Weight</TableCell>
                    </TableRow>
                </TableHead>
                <TableBody>
                    {rows.length === 0 ? (
                        <TableRow>
                            <TableCell colSpan={3} sx={{pl: 0}}>No changes</TableCell>
                        </TableRow>
                    ) : rows.map(change => (
                        <TableRow key={change.key}>
                            <TableCell sx={{pl: 0, wordBreak: "break-word"}}>{label(change.key)}</TableCell>
                            <TableCell align="right" title={`${change.relaysBefore} → ${change.relaysAfter} relays`}>
                                {formatSigned(change.relayChange)}
                            </TableCell>
                            <TableCell align="right" sx={{pr: 0, whiteSpace: "nowrap"}}>
                                {change.relaysBefore === 0 ? "new" : change.weightChange !== undefined
                                    ? formatPercentChange(change.weightChange)
                                    : "–"}
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
            {changes.length > collapsedRowCount ? (
                <Button size="small" onClick={() => setExpanded(!expanded)}>
                    {expanded ? "Show fewer" : `Show all ${changes.length}`}
                </Button>
            ) : null}
        </Box>
    )
}

export default DayComparisonPanel
