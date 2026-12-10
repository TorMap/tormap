import {Pause as PauseIcon, PlayArrow as PlayArrowIcon} from "@mui/icons-material";
import {Box, Button, IconButton, Tooltip, Typography} from "@mui/material";
import {useAtom, useAtomValue} from "jotai";
import {FunctionComponent} from "react";

import {tooltipTimeDelay} from "../../config";
import {useDate} from "../../context/date-context";
import {monthOfDay} from "../../util/api-v1";
import {preloadDayRelays} from "../../util/day-relays";
import {nextPlaybackStep, playbackSteps, upcomingPlaybackDays} from "../../util/playback";
import {preloadTimelineMonth} from "../../util/timeline-months";
import {TrafficAnimationHint} from "../leaflet/TrafficAnimationHint";
import {playbackDayAtom, playbackStepAtom, playingAtom} from "./playback-atoms";

interface Props {
    /**
     * Whether the selected day is shown next to the buttons, on screens without the date slider
     */
    showDay?: boolean
}

/**
 * A play/pause button for the timeline and a small button cycling through the step sizes. The space key plays and
 * pauses as well.
 */
export const PlaybackControls: FunctionComponent<Props> = ({showDay = false}) => {
    // App context
    const {availableDays, selectedDate} = useDate()

    // Atom state
    const [playing, setPlaying] = useAtom(playingAtom)
    const [step, setStep] = useAtom(playbackStepAtom)
    const playbackDay = useAtomValue(playbackDayAtom)

    const stepEntry = playbackSteps.find(entry => entry.step === step) ?? playbackSteps[0]

    // Loads the first day playback will show while the user is about to press play, so it starts without waiting
    const preloadNextDay = () => {
        if (playing || !selectedDate) return
        const index = availableDays.indexOf(selectedDate)
        const next = index === availableDays.length - 1 ? 0 : upcomingPlaybackDays(availableDays, index, step, 1)[0]
        if (next === undefined) return
        // The video starts from the monthly data, day by day playback (the fallback) from the next day
        preloadTimelineMonth(monthOfDay(availableDays[next]))
        preloadDayRelays(availableDays[next])
    }

    return (
        <Box sx={{display: "flex", alignItems: "center", gap: 0.5}}>
            <Tooltip title={`${playing ? "Pause" : "Play"} (Space)`} enterDelay={tooltipTimeDelay}>
                <span>
                    <IconButton
                        aria-label={playing ? "Pause timeline" : "Play timeline"}
                        aria-keyshortcuts={"Space"}
                        disabled={availableDays.length === 0}
                        onClick={() => setPlaying(!playing)}
                        onPointerEnter={preloadNextDay}
                        onFocus={preloadNextDay}
                        size={"small"}
                        color={"primary"}
                    >
                        {playing ? <PauseIcon/> : <PlayArrowIcon/>}
                    </IconButton>
                </span>
            </Tooltip>
            {showDay && selectedDate ? (
                <Typography variant={"body2"} sx={{fontVariantNumeric: "tabular-nums"}} aria-live={"off"}>
                    {playbackDay ?? selectedDate}
                </Typography>
            ) : null}
            <Tooltip title={"Step size while playing"} enterDelay={tooltipTimeDelay}>
                <Button
                    aria-label={`Speed: ${stepEntry.name}`}
                    onClick={() => setStep(nextPlaybackStep(step))}
                    size={"small"}
                    sx={{minWidth: 0, px: 0.75, textTransform: "none"}}
                >
                    {stepEntry.label}
                </Button>
            </Tooltip>
            {/* Small screens have no room in this row, they show the hint above it */}
            {!showDay && <TrafficAnimationHint/>}
        </Box>
    )
}
