import {Pause as PauseIcon, PlayArrow as PlayArrowIcon} from "@mui/icons-material";
import {Box, Button, CircularProgress, IconButton, Tooltip} from "@mui/material";
import {useAtom, useAtomValue} from "jotai";
import {FunctionComponent} from "react";

import {tooltipTimeDelay} from "../../config";
import {useDate} from "../../context/date-context";
import {preloadDayRelays} from "../../util/day-relays";
import {nextPlaybackSpeed, playbackStepOf, upcomingPlaybackDays} from "../../util/playback";
import {preloadTimelineFrames, timelinePeriodOf} from "../../util/timeline-frames";
import {TrafficAnimationHint} from "../leaflet/TrafficAnimationHint";
import {DayChipPicker} from "./DayChipPicker";
import {playbackBufferingAtom, playbackDayAtom, playbackSpeedAtom, playingAtom} from "./playback-atoms";

interface Props {
    /**
     * Whether the selected day is shown next to the buttons, on screens without the date slider
     */
    showDay?: boolean
}

/**
 * A play/pause button for the timeline, which shows a spinner while the video waits for data, and next to it a small
 * button cycling through the speeds. The space key plays and pauses as well.
 */
export const PlaybackControls: FunctionComponent<Props> = ({showDay = false}) => {
    // App context
    const {availableDays, selectedDate} = useDate()

    // Atom state
    const [playing, setPlaying] = useAtom(playingAtom)
    const [speed, setSpeed] = useAtom(playbackSpeedAtom)
    const playbackDay = useAtomValue(playbackDayAtom)
    const buffering = useAtomValue(playbackBufferingAtom)
    const step = playbackStepOf(speed)

    // Loads the first day playback will show while the user is about to press play, so it starts without waiting
    const preloadNextDay = () => {
        if (playing || !selectedDate) return
        const index = availableDays.indexOf(selectedDate)
        const next = index === availableDays.length - 1 ? 0 : upcomingPlaybackDays(availableDays, index, step, 1)[0]
        if (next === undefined) return
        // The video starts at the selected day (or the first one after the latest), day by day playback (the fallback)
        // at the next day
        preloadTimelineFrames(timelinePeriodOf(step, availableDays[next === 0 ? 0 : index]))
        preloadDayRelays(availableDays[next])
    }

    return (
        <Box sx={{display: "flex", alignItems: "center", gap: 0.5}}>
            <Tooltip title={`${playing ? "Pause" : "Play"} (Space)`} enterDelay={tooltipTimeDelay}>
                <Box component={"span"} sx={{position: "relative", display: "inline-flex"}}>
                    <IconButton
                        aria-label={playing ? "Pause timeline" : "Play timeline"}
                        aria-keyshortcuts={"Space"}
                        aria-busy={playing && buffering}
                        disabled={availableDays.length === 0}
                        onClick={() => setPlaying(!playing)}
                        onPointerEnter={preloadNextDay}
                        onFocus={preloadNextDay}
                        size={"small"}
                        color={"primary"}
                    >
                        {playing ? <PauseIcon/> : <PlayArrowIcon/>}
                    </IconButton>
                    {playing && buffering ? (
                        <CircularProgress
                            size={34}
                            thickness={2}
                            aria-hidden={"true"}
                            sx={{position: "absolute", inset: 0, margin: "auto", pointerEvents: "none"}}
                        />
                    ) : null}
                </Box>
            </Tooltip>
            <Tooltip title={"Speed while playing"} enterDelay={tooltipTimeDelay}>
                <Button
                    aria-label={`Speed: ${speed.name}`}
                    onClick={() => setSpeed(nextPlaybackSpeed(speed))}
                    size={"small"}
                    // The same width for every speed, so the chip does not change size when it changes
                    sx={{minWidth: "3.6em", px: 0.75, textTransform: "none", whiteSpace: "nowrap"}}
                >
                    {speed.label}
                </Button>
            </Tooltip>
            {showDay && selectedDate ? (
                <DayChipPicker shownDay={playbackDay ?? selectedDate}/>
            ) : null}
            {/* Small screens have no room in this row, they show the hint above it */}
            {!showDay && <TrafficAnimationHint/>}
        </Box>
    )
}
