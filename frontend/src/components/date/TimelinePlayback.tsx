import {useMediaQuery} from "@mui/material";
import {useAtom, useAtomValue} from "jotai";
import {FunctionComponent, useEffect, useRef} from "react";

import {useDate} from "../../context/date-context";
import {loadDayRelays, loadedDayRelays, preloadDayRelays} from "../../util/day-relays";
import {playbackStepOf, upcomingPlaybackDays} from "../../util/playback";
import {loadTimelineFrames, timelinePeriodOf} from "../../util/timeline-frames";
import {playbackSpeedAtom, playingAtom, videoPlaybackAtom} from "./playback-atoms";

/**
 * Time each day is shown while the timeline plays
 */
export const playbackIntervalMillis = 700
/**
 * Time each day is shown while the timeline plays, if the user prefers reduced motion
 */
export const reducedMotionPlaybackIntervalMillis = 2500
/**
 * How many upcoming days are loaded ahead while the timeline plays
 */
const preloadedDayCount = 3

/**
 * Moves the selected day forward while the timeline plays day by day, which it does if it can not play as a video
 * (see TimelineVideoLayer), e.g. with an older backend, offline or if the user prefers reduced motion. Upcoming days are loaded ahead, so playback does not
 * stall. If the next day is still loading, a later day that is already loaded is shown instead. Playback stops at the
 * latest day, when a day cannot be loaded and as soon as the user selects another day.
 */
export const TimelinePlayback: FunctionComponent = () => {
    // App context
    const {availableDays, selectedDate, setSelectedDate} = useDate()

    // Atom state
    const [playing, setPlaying] = useAtom(playingAtom)
    // Day by day playback moves as far per step as the video does per frame
    const step = playbackStepOf(useAtomValue(playbackSpeedAtom))
    // Plays day by day only if the timeline can not play as a video (see TimelineVideoLayer)
    const [videoPlayback, setVideoPlayback] = useAtom(videoPlaybackAtom)

    const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)")

    // The day playback selected last. Undefined while paused.
    const playedDay = useRef<string | undefined>(undefined)
    const latestSelectedDate = useRef(selectedDate)

    // Decides how to play once playback starts: as a video if the frames to start from can be loaded, otherwise (older
    // backend, offline) or if the user prefers reduced motion, day by day
    useEffect(() => {
        if (!playing) {
            if (videoPlayback !== undefined) setVideoPlayback(undefined)
            return
        }
        if (videoPlayback !== undefined || availableDays.length === 0) return
        if (reducedMotion) {
            setVideoPlayback(false)
            return
        }
        let active = true
        const latest = availableDays[availableDays.length - 1]
        const startDay = !latestSelectedDate.current || latestSelectedDate.current === latest
            ? availableDays[0]
            : latestSelectedDate.current
        loadTimelineFrames(timelinePeriodOf(step, startDay)).then(
            () => active && setVideoPlayback(true),
            () => active && setVideoPlayback(false),
        )
        return () => {
            active = false
        }
    }, [availableDays, playing, reducedMotion, setVideoPlayback, step, videoPlayback])

    useEffect(() => {
        latestSelectedDate.current = selectedDate
        // Any other day was selected by the user, which stops playback
        if (playing && playedDay.current !== undefined && selectedDate !== playedDay.current) setPlaying(false)
    }, [playing, selectedDate, setPlaying])

    useEffect(() => {
        if (!playing) {
            playedDay.current = undefined
            return
        }
        if (videoPlayback !== false) return
        if (availableDays.length === 0) {
            setPlaying(false)
            return
        }
        let active = true
        let timer: ReturnType<typeof setTimeout> | undefined
        const interval = reducedMotion ? reducedMotionPlaybackIntervalMillis : playbackIntervalMillis

        const select = (day: string) => {
            playedDay.current = day
            setSelectedDate(day)
            timer = setTimeout(advance, interval)
        }

        const advance = () => {
            if (!active) return
            const index = availableDays.indexOf(playedDay.current ?? latestSelectedDate.current ?? "")
            const upcoming = upcomingPlaybackDays(availableDays, index, step, preloadedDayCount)
                .map(i => availableDays[i])
            if (upcoming.length === 0) {
                setPlaying(false)
                return
            }
            upcoming.forEach(preloadDayRelays)
            const ready = upcoming.find(day => loadedDayRelays(day) !== undefined)
            if (ready) {
                select(ready)
            } else {
                // Nothing is loaded yet, so wait for the next day instead of skipping ahead
                loadDayRelays(upcoming[0]).then(() => {
                    if (active) select(upcoming[0])
                }, () => {
                    if (active) setPlaying(false)
                })
            }
        }

        if (playedDay.current === undefined) {
            // Playing from the latest day starts over at the first day
            if (latestSelectedDate.current === availableDays[availableDays.length - 1]) {
                select(availableDays[0])
            } else {
                advance()
            }
        } else {
            // The speed changed while playing, the current day stays for a full interval
            timer = setTimeout(advance, interval)
        }
        return () => {
            active = false
            clearTimeout(timer)
        }
    }, [availableDays, playing, reducedMotion, setPlaying, setSelectedDate, step, videoPlayback])

    return null
}
