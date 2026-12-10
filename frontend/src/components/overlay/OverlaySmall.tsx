import {Close as CloseIcon, Settings as SettingsIcon} from "@mui/icons-material";
import {AppBar, Box, Button, Dialog, DialogActions, Fab, IconButton, Paper, Toolbar, Typography} from "@mui/material";
import {useAtomValue} from "jotai";
import {FunctionComponent, useState} from "react";

import {SlideUpTransition} from "../../types/ui";
import {AppSettings} from "../accordion/AppSettings";
import {MapStats} from "../accordion/MapStats";
import {PlaybackControls} from "../date/PlaybackControls";
import {ResponsiveDatePicker} from "../date/ResponsiveDatePicker";
import {relaySearchOnMapAtom} from "../dialogs/relay/relay-details-atoms";
import {TrafficAnimationHint} from "../leaflet/TrafficAnimationHint";

/**
 * A component wrapping all UI elements for devices with small screen sizes
 */
export const OverlaySmall: FunctionComponent = () => {
    // Component state
    const [open, setOpen] = useState(false);

    // Close the settings as soon as search results are shown on the map, otherwise they would cover the map
    const relaySearchOnMap = useAtomValue(relaySearchOnMapAtom)
    const [syncedRelaySearchOnMap, setSyncedRelaySearchOnMap] = useState(relaySearchOnMap)
    if (syncedRelaySearchOnMap !== relaySearchOnMap) {
        setSyncedRelaySearchOnMap(relaySearchOnMap)
        if (relaySearchOnMap) setOpen(false)
    }

    return (
        <Box>
            {/* Small screens have no date slider, so the timeline controls show the selected day */}
            <Paper elevation={6} sx={{
                position: "fixed",
                bottom: 28,
                left: "50%",
                transform: "translateX(-50%)",
                // Centered with left: 50%, the chip would otherwise only get half the screen and wrap the day
                width: "max-content",
                // On very narrow screens it moves to the left, so it stays clear of the settings button
                "@media (max-width: 369px)": {left: 12, transform: "none"},
                borderRadius: 6,
                pl: 0.5,
                pr: 0.5,
            }}>
                <PlaybackControls showDay={true}/>
            </Paper>
            <Box sx={{position: "fixed", bottom: 84, left: "50%", transform: "translateX(-50%)"}}>
                <TrafficAnimationHint/>
            </Box>
            <Fab
                size={"large"}
                color={"primary"}
                aria-label={"more settings"}
                sx={{position: "fixed", right: 20, bottom: 20}}
                onClick={() => setOpen(true)}
            >
                <SettingsIcon/>
            </Fab>
            <Dialog
                open={open}
                fullScreen
                slotProps={{paper: {"aria-label": "Settings"}}}
                onClose={() => setOpen(false)}
                slots={{transition: SlideUpTransition}}
            >
                <AppBar sx={{position: 'relative'}}>
                    <Toolbar>
                        <Typography variant="h6">
                            Settings
                        </Typography>
                        <IconButton aria-label="close" sx={{
                            position: "absolute",
                            right: "10px",
                            top: "10px",
                        }} onClick={() => setOpen(false)}>
                            <CloseIcon/>
                        </IconButton>
                    </Toolbar>
                </AppBar>
                <ResponsiveDatePicker largeScreen={false} />
                {/* The bottom padding lets the last rows scroll above the fixed back button */}
                <Box sx={{padding: 1, paddingBottom: 10}}>
                    <AppSettings elevation={0}/>
                    <Box sx={{height: "16px"}}/>
                    <MapStats elevation={0} defaultExpanded={false}/>
                </Box>
                <DialogActions sx={{
                    position: "fixed",
                    bottom: 5,
                    right: 5,
                }}>
                    <Button
                        onClick={() => setOpen(false)}
                        variant={"contained"}
                        size={"large"}
                    >
                        Back
                    </Button>
                </DialogActions>
            </Dialog>
        </Box>
    )
}

export default OverlaySmall
