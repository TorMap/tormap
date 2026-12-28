import {Box} from "@mui/material";
import {FunctionComponent} from "react";

import {AppSettings} from "../accordion/AppSettings";
import {MapStats} from "../accordion/MapStats";
import {DateSlider} from "../date/DateSlider";
import {PlaybackControls} from "../date/PlaybackControls";
import {RelayCountTimeline} from "../date/RelayCountTimeline";
import {ResponsiveDatePicker} from "../date/ResponsiveDatePicker";
import {TrafficAnimationHint} from "../leaflet/TrafficAnimationHint";

/**
 * A component wrapping all UI elements for devices with large screen sizes
 */
export const OverlayLarge: FunctionComponent = () => {
    return (
        <Box>
            <Box sx={{
                position: "fixed",
                bottom: "15px",
                width: "50%",
                left: "25%",
                display: "flex",
                alignItems: "flex-end",
                gap: 1,
            }}>
                {/* Next to the track of the slider, below its value label and above its month labels */}
                <Box sx={{mb: "26px"}}>
                    <PlaybackControls/>
                </Box>
                <Box sx={{flex: 1, minWidth: 0}}>
                    <RelayCountTimeline/>
                    <DateSlider/>
                </Box>
                {/* Centered above the timeline and outside its layout, so the timeline keeps its width */}
                <Box sx={{position: "absolute", bottom: "100%", left: "50%", transform: "translateX(-50%)", mb: 1}}>
                    <TrafficAnimationHint/>
                </Box>
            </Box>
            <ResponsiveDatePicker largeScreen={true}/>
            <Box sx={{
                position: "fixed",
                right: "1%",
                top: "15px",
                // Leave room for the date field in the bottom right corner and scroll the panel instead
                maxHeight: "calc(100vh - 110px)",
                overflowY: "auto",
                // A constant width, so the panel does not grow or shrink with its content. The scrollbar gutter is
                // reserved, so the content does not move when the panel starts to scroll.
                width: "20%",
                minWidth: "280px",
                scrollbarGutter: "stable",
            }}>
                <AppSettings elevation={24}/>
            </Box>
            <Box sx={{
                position: "fixed",
                left: "1%",
                bottom: "15px",
                maxWidth: "20%",
            }}>
                <MapStats elevation={24} defaultExpanded={true}/>
            </Box>
        </Box>
    )
}

export default OverlayLarge