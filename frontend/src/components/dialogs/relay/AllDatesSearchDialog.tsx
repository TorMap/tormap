import {Close as CloseIcon, InfoOutlined} from "@mui/icons-material";
import {
    Alert,
    Box,
    Button,
    CircularProgress,
    Dialog,
    DialogContent,
    DialogTitle,
    FormControl,
    IconButton,
    InputLabel,
    Divider,
    List,
    ListItem,
    ListItemButton,
    ListSubheader,
    ListItemText,
    MenuItem,
    Select,
    Stack,
    TextField,
    useMediaQuery,
    useTheme,
} from "@mui/material";
import {useAtom, useSetAtom} from "jotai";
import {FunctionComponent, useEffect, useState} from "react";

import {useDate} from "../../../context/date-context";
import {RelaySearchPageDto, RelaySearchResultDto} from "../../../dto/relay";
import {SlideUpTransition} from "../../../types/ui";
import {
    AllDatesSearchCriterion,
    allDatesSearchPath,
    canLoadMoreAllDates,
    dayOfSearchResult,
    guessAllDatesSearchCriterion,
    MAX_ALL_DATES_SEARCH_RESULTS,
} from "../../../util/relay-search";
import {backend, BackendError} from "../../../util/util";
import {allDatesSearchAtom, followRelayAtom} from "./relay-details-atoms";

const criterionLabel: Record<AllDatesSearchCriterion, string> = {
    nickname: "Nickname",
    fingerprint: "Fingerprint",
    address: "IP address",
    as: "AS number",
}

const criterionHelp: Record<AllDatesSearchCriterion, string> = {
    nickname: "Any part of the nickname, or a pattern with * and ?",
    fingerprint: "The fingerprint or its first 4 or more characters",
    address: "An IPv4 address, or its first octets ending with a dot like 192.0.2.",
    as: "The number of the autonomous system, like 24940",
}

// Waits for a pause in typing, so that not every key press is a request
const SEARCH_DELAY_MS = 400

interface SearchState {
    path: string
    relays: RelaySearchResultDto[]
    hasMore: boolean
    isLoading: boolean
    error?: string
}

const describeMonths = (result: RelaySearchResultDto) => {
    const count = result.months.length
    const range = result.firstMonth === result.lastMonth ? result.firstMonth : `${result.firstMonth} to ${result.lastMonth}`
    return `${range} (${count} ${count === 1 ? "month" : "months"})`
}

interface SearchResultsProps {
    relays: RelaySearchResultDto[]
    availableDays: string[]
    jump: (result: RelaySearchResultDto, day: string) => void
}

/**
 * The relays found, those the map can show first. Relays the map has no day for are listed below a separator that
 * says why they can not be opened.
 */
const SearchResults: FunctionComponent<SearchResultsProps> = ({relays, availableDays, jump}) => {
    const withDays = relays.map(result => ({result, day: dayOfSearchResult(result, availableDays)}))
    const onMap = withDays.filter(({day}) => day)
    const notOnMap = withDays.filter(({day}) => !day).map(({result}) => result)
    const firstDay = availableDays[0]
    const allBeforeMap = !!firstDay && notOnMap.every(result => result.lastMonth < firstDay.slice(0, 7))

    const details = (result: RelaySearchResultDto, day?: string) => {
        const autonomousSystem = result.autonomousSystemNumber ?
            ` · AS${result.autonomousSystemNumber}${result.autonomousSystemName ? ` ${result.autonomousSystemName}` : ""}` : ""
        return (
            <ListItemText
                primary={result.nickname}
                slotProps={{primary: {color: day ? undefined : "text.secondary"}}}
                secondary={
                    <>
                        <Box component="span" sx={{display: "block", overflowWrap: "anywhere"}}>{result.fingerprint}</Box>
                        <Box component="span" sx={{display: "block"}}>{result.address}{autonomousSystem}</Box>
                        <Box component="span" sx={{display: "block"}}>
                            Seen {describeMonths(result)}{day && `, shows ${day}`}
                        </Box>
                    </>
                }
            />
        )
    }

    return (
        <List aria-label="Relays found">
            {onMap.map(({result, day}) =>
                <ListItemButton key={result.fingerprint} onClick={() => jump(result, day!)}>
                    {details(result, day)}
                </ListItemButton>
            )}
            {notOnMap.length > 0 &&
                <>
                    <Divider component="li" sx={{mt: onMap.length > 0 ? 1 : 0}}/>
                    <ListSubheader disableSticky sx={{display: "flex", alignItems: "center", gap: 1, lineHeight: 1.5, py: 1.5, bgcolor: "transparent"}}>
                        <InfoOutlined fontSize="small"/>
                        {allBeforeMap ?
                            `Not on the map: these relays were only seen before the map starts on ${firstDay}, so they can not be opened.` :
                            "Not on the map: the map has no days in the months these relays were seen, so they can not be opened."}
                    </ListSubheader>
                    {notOnMap.map(result =>
                        <ListItem key={result.fingerprint} aria-disabled="true">{details(result)}</ListItem>
                    )}
                </>}
        </List>
    )
}

/**
 * Searches relays across all dates and jumps to the latest day a chosen relay matched on
 */
export const AllDatesSearchDialog: FunctionComponent = () => {
    const theme = useTheme()
    const isLargeScreen = useMediaQuery(theme.breakpoints.up("lg"))
    const {availableDays, setSelectedDate} = useDate()
    const setFollowRelay = useSetAtom(followRelayAtom)
    const [initialTerm, setInitialTerm] = useAtom(allDatesSearchAtom)
    const isOpen = initialTerm !== undefined

    const [term, setTerm] = useState("")
    const [criterion, setCriterion] = useState<AllDatesSearchCriterion>("nickname")
    const [search, setSearch] = useState<SearchState>()

    // Start with the term of the day's search, and guess what it is
    const [syncedInitialTerm, setSyncedInitialTerm] = useState<string>()
    if (syncedInitialTerm !== initialTerm) {
        setSyncedInitialTerm(initialTerm)
        if (initialTerm !== undefined) {
            setTerm(initialTerm)
            setCriterion(guessAllDatesSearchCriterion(initialTerm))
            setSearch(undefined)
        }
    }

    const trimmedTerm = term.trim()
    const path = trimmedTerm ? allDatesSearchPath(criterion, trimmedTerm) : undefined

    useEffect(() => {
        if (!isOpen || !path) return undefined
        let isCancelled = false
        const timeout = setTimeout(() => {
            setSearch({path, relays: [], hasMore: false, isLoading: true})
            backend.get<RelaySearchPageDto>(path).then(response => {
                if (isCancelled) return
                const relays = Array.isArray(response.data?.relays) ? response.data.relays : []
                setSearch({path, relays, hasMore: !!response.data?.hasMore, isLoading: false})
            }).catch((error: unknown) => {
                if (!isCancelled) setSearch({path, relays: [], hasMore: false, isLoading: false, error: errorMessage(error)})
            })
        }, SEARCH_DELAY_MS)
        return () => {
            isCancelled = true
            clearTimeout(timeout)
        }
    }, [isOpen, path])

    const loadMore = () => {
        if (!search || !path) return
        const offset = search.relays.length
        setSearch({...search, isLoading: true})
        backend.get<RelaySearchPageDto>(allDatesSearchPath(criterion, trimmedTerm, offset)).then(response => {
            const relays = Array.isArray(response.data?.relays) ? response.data.relays : []
            setSearch(current => current?.path === path ?
                {path, relays: [...current.relays, ...relays], hasMore: !!response.data?.hasMore, isLoading: false} :
                current)
        }).catch((error: unknown) => {
            setSearch(current => current?.path === path ? {...current, isLoading: false, error: errorMessage(error)} : current)
        })
    }

    const close = () => setInitialTerm(undefined)

    const jump = (result: RelaySearchResultDto, day: string) => {
        setFollowRelay({fingerprint: result.fingerprint, day, notifyIfMissing: true})
        setSelectedDate(day)
        close()
    }

    const current = search?.path === path ? search : undefined
    const title = "Search all dates"
    return (
        <Dialog
            open={isOpen}
            onClose={close}
            maxWidth={"md"}
            fullWidth={true}
            fullScreen={!isLargeScreen}
            slots={isLargeScreen ? undefined : {transition: SlideUpTransition}}
            slotProps={{
                paper: {
                    "aria-label": title,
                    sx: isLargeScreen ? {minHeight: "70vh", maxHeight: "80vh"} : undefined,
                }
            }}
        >
            <DialogTitle>
                {title}
                <IconButton aria-label="close" sx={{position: "absolute", right: "10px", top: "10px"}} onClick={close}>
                    <CloseIcon/>
                </IconButton>
            </DialogTitle>
            <DialogContent dividers>
                <Stack direction={{xs: "column", sm: "row"}} spacing={2} sx={{mb: 1}}>
                    <FormControl size="small" sx={{minWidth: 150}}>
                        <InputLabel id="all-dates-search-by-label">Search by</InputLabel>
                        <Select
                            labelId="all-dates-search-by-label"
                            label="Search by"
                            value={criterion}
                            onChange={event => setCriterion(event.target.value as AllDatesSearchCriterion)}
                        >
                            {(Object.keys(criterionLabel) as AllDatesSearchCriterion[]).map(key =>
                                <MenuItem key={key} value={key}>{criterionLabel[key]}</MenuItem>
                            )}
                        </Select>
                    </FormControl>
                    <TextField
                        label={criterionLabel[criterion]}
                        helperText={criterionHelp[criterion]}
                        size="small"
                        fullWidth
                        value={term}
                        onChange={event => setTerm(event.target.value)}
                    />
                </Stack>
                {current?.error && <Alert severity="warning">{current.error}</Alert>}
                {current && !current.error && !current.isLoading && current.relays.length === 0 &&
                    <Box sx={{textAlign: "center", p: 2}}>No relays found</Box>}
                {current && current.relays.length > 0 &&
                    <SearchResults relays={current.relays} availableDays={availableDays} jump={jump}/>}
                {current?.isLoading && <Box sx={{textAlign: "center", p: 2}}><CircularProgress color="inherit" size={22.5}/></Box>}
                {current?.hasMore && !current.isLoading && (canLoadMoreAllDates(current.hasMore, current.relays.length) ?
                    <Button variant="outlined" fullWidth onClick={loadMore}>Show more relays</Button> :
                    <Box sx={{textAlign: "center", p: 2}}>
                        Only the first {MAX_ALL_DATES_SEARCH_RESULTS} relays are shown. Narrow the search down.
                    </Box>)}
            </DialogContent>
        </Dialog>
    )
}

/**
 * The server explains malformed searches; other failures are shown as a connection problem
 */
const errorMessage = (error: unknown): string => {
    if (error instanceof BackendError) {
        const message = (error.data as { message?: unknown } | undefined)?.message
        if (error.status === 400 && typeof message === "string" && message) return message
        if (error.status === 429 || error.status === 503) {
            return typeof message === "string" && message ? message : "The search is busy. Please try again later."
        }
    }
    return "The search failed. Please try again later."
}

export default AllDatesSearchDialog
