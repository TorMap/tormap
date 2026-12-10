import {History, Map as MapIcon} from "@mui/icons-material";
import {Box, Button, CircularProgress, List, ListItemButton, ListItemIcon, ListItemText} from "@mui/material";
import {FunctionComponent, useEffect, useRef, useState} from "react";

import {RelayFamilyIcon, RelayTypeIcon} from "../../../types/icons";
import {RelayIdentifierMatch} from "../../../types/relay";
import {calculateFamilyColor} from "../../../util/layer-construction";
import {RelaySearchField} from "../../../util/relay-search";

interface Props {
    /**
     * Relay matches
     */
    relayMatches: RelayIdentifierMatch[]

    /**
     * ID of currently selected relay
     */
    selectedRelayId?: string

    /**
     * Setter for the currently selected relay
     */
    setSelectedRelayId: (fingerprint: string) => void

    /**
     * Shows the relay matches on the map, if available
     */
    showMatchesOnMap?: () => void

    /**
     * Opens the search across all dates with the current search, if there is one
     */
    searchAllDates?: () => void
}

const MATCHES_PER_SCROLL = 50

const searchFieldLabel: Record<RelaySearchField, string> = {
    nickname: "Nickname",
    fingerprint: "Fingerprint",
    autonomousSystem: "Autonomous system",
    country: "Country",
}

export const RelayList: FunctionComponent<Props> = ({
                                                        relayMatches,
                                                        selectedRelayId,
                                                        setSelectedRelayId,
                                                        showMatchesOnMap,
                                                        searchAllDates,
                                                    }) => {
    // Component state
    const [numberOfMatchesToDisplay, setNumberOfMatchesToDisplay] = useState(MATCHES_PER_SCROLL)

    // Start again with the first batch when the matches change, e.g. after a search
    const [syncedRelayMatches, setSyncedRelayMatches] = useState(relayMatches)
    if (syncedRelayMatches !== relayMatches) {
        setSyncedRelayMatches(relayMatches)
        setNumberOfMatchesToDisplay(MATCHES_PER_SCROLL)
    }

    const hasMore = numberOfMatchesToDisplay < relayMatches.length
    const loaderRef = useRef<HTMLDivElement>(null)

    // Load the next batch once the loader at the end of the list scrolls into view
    useEffect(() => {
        const loader = loaderRef.current
        if (!hasMore || !loader) return
        const observer = new IntersectionObserver((entries) => {
            if (entries.some(entry => entry.isIntersecting)) {
                setNumberOfMatchesToDisplay(count => count + MATCHES_PER_SCROLL)
            }
        })
        observer.observe(loader)
        return () => observer.disconnect()
    }, [hasMore, numberOfMatchesToDisplay])

    return (
        <Box>
            {showMatchesOnMap &&
                <Box sx={{p: "16px 16px 0 16px"}}>
                    <Button variant="outlined" startIcon={<MapIcon/>} fullWidth={true} onClick={showMatchesOnMap}>
                        Show {relayMatches.length} {relayMatches.length === 1 ? "result" : "results"} on map
                    </Button>
                </Box>}
            {searchAllDates &&
                <Box sx={{p: "8px 16px 0 16px"}}>
                    <Button variant="text" startIcon={<History/>} fullWidth={true} onClick={searchAllDates}>
                        Search all dates
                    </Button>
                </Box>}
            {relayMatches.length > 0 ?
                <List>
                    {relayMatches.slice(0, numberOfMatchesToDisplay).map(relayMatch =>
                        (
                            <ListItemButton
                                key={relayMatch.fingerprint}
                                selected={relayMatch.fingerprint === selectedRelayId}
                                onClick={() => setSelectedRelayId(relayMatch.fingerprint)}
                            >
                                <ListItemText
                                    primary={relayMatch.nickname}
                                    secondary={relayMatch.searchMatch &&
                                        `${searchFieldLabel[relayMatch.searchMatch.field]}: ${relayMatch.searchMatch.description}`}
                                    slotProps={{secondary: {sx: {overflowWrap: "anywhere"}}}}
                                />
                                <ListItemIcon sx={{minWidth: "70px"}}>
                                    <RelayTypeIcon relayType={relayMatch.relayType}/>
                                    {relayMatch.familyId &&
                                        <Box sx={{color: calculateFamilyColor(relayMatch.familyId), ml: 2}}>
                                            {RelayFamilyIcon}
                                        </Box>
                                    }
                                </ListItemIcon>
                            </ListItemButton>
                        )
                    )}
                </List>
                : <Box sx={{textAlign: "center", p: "16px"}}>No results found</Box>}
            {hasMore &&
                <Box ref={loaderRef} sx={{textAlign: "center"}}><CircularProgress
                    color={"inherit"}
                    sx={{
                        backgroundColor: "transparent",
                        color: "rgba(255,255,255,.6)",
                        zIndex: 1000,
                    }}/></Box>}
        </Box>
    )
}
