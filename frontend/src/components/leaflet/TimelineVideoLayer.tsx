import {useAtom, useAtomValue, useSetAtom} from "jotai";
import {FunctionComponent, useEffect, useRef} from "react";

import {useDate} from "../../context/date-context";
import {useSettings} from "../../context/settings-context";
import {RelayType} from "../../types/relay";
import {PlaybackStep, playbackStepOf} from "../../util/playback";
import {TimelineGlRenderer} from "../../util/timeline-gl";
import {
    dayNumber,
    dayOfNumber,
    loadedTimelineFrames,
    preloadTimelineFrames,
    timelinePeriodOf,
} from "../../util/timeline-frames";
import {
    playbackBufferingAtom,
    playbackDayAtom,
    playbackSpeedAtom,
    playingAtom,
    videoPlaybackAtom,
} from "../date/playback-atoms";
import {useMap} from "./map";

// Seconds of video loaded ahead while playing
const preloadSeconds = 4
// Seconds of video that must be loaded before the video goes on after waiting for data, so it does not stutter
const resumeSeconds = 1.5
// Radius of a relay dot in CSS pixels, about the size of the markers of the full map
const dotRadius = 2.5
// Shown while the video plays: the canvas of the video. Hidden: the layers of the full map.
const playingClass = "timeline-video-playing"

interface Frame {
    key: string
    bit: number
    day: number
}

/**
 * Plays the timeline like a video at a speed in time per second, drawn with WebGL from the compact frames of the
 * timeline (every day, or the first day of each week or month at faster speeds), with relays fading from one frame to
 * the next (see TimelineGlRenderer). Data for the next seconds is loaded ahead. If it does not arrive in time, the video
 * waits (buffering) instead of showing gaps. The selected day only changes when playback stops, then the full map shows
 * that day again. TimelinePlayback decides whether the timeline plays as a video.
 */
export const TimelineVideoLayer: FunctionComponent = () => {
    const map = useMap()

    // App context
    const {availableDays, selectedDate, setSelectedDate} = useDate()
    const {settings} = useSettings()

    // Atom state
    const [playing, setPlaying] = useAtom(playingAtom)
    const speed = useAtomValue(playbackSpeedAtom)
    const setBuffering = useSetAtom(playbackBufferingAtom)
    const setPlaybackDay = useSetAtom(playbackDayAtom)
    const [videoPlayback, setVideoPlayback] = useAtom(videoPlaybackAtom)

    // The selected day when the video started. Another selected day while playing means the user picked a day.
    const startDay = useRef<string | undefined>(undefined)
    // The day the video shows, applied as selected day when it stops on its own or is paused
    const shownDay = useRef<string | undefined>(undefined)
    const userPickedDay = useRef(false)

    // A day picked by the user while the video plays stops it and keeps that day
    useEffect(() => {
        if (videoPlayback && startDay.current !== undefined && selectedDate !== startDay.current) {
            userPickedDay.current = true
            setPlaying(false)
        }
    }, [selectedDate, setPlaying, videoPlayback])

    // Read while drawing, so changing them does not restart the video
    const settingsRef = useRef(settings)
    const speedRef = useRef(speed)
    useEffect(() => {
        settingsRef.current = settings
        speedRef.current = speed
    }, [settings, speed])

    useEffect(() => {
        if (!playing || !videoPlayback || availableDays.length === 0) return
        const container = map.getContainer()
        const canvas = document.createElement("canvas")
        canvas.className = "timeline-video"
        canvas.setAttribute("aria-hidden", "true")
        Object.assign(canvas.style, {
            position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none", zIndex: "450",
        })
        let renderer: TimelineGlRenderer
        try {
            renderer = new TimelineGlRenderer(canvas, window.devicePixelRatio || 1, dotRadius)
        } catch {
            // Without WebGL 2 the timeline plays day by day
            setVideoPlayback(false)
            return
        }
        container.appendChild(canvas)
        container.classList.add(playingClass)
        const resize = () => {
            const {x, y} = map.getSize()
            renderer.resize(x, y)
        }
        resize()
        map.on("resize", resize)

        // The periods with data of each step in ascending order, so gaps in the archive are skipped
        const periodsByStep = new Map<PlaybackStep, string[]>()
        const periodsOf = (step: PlaybackStep): string[] => {
            let periods = periodsByStep.get(step)
            if (!periods) {
                periods = [...new Set(availableDays.map(day => timelinePeriodOf(step, day)))]
                periodsByStep.set(step, periods)
            }
            return periods
        }
        // The index of the period containing a point in time, or the last one before it
        const periodIndex = (periods: string[], step: PlaybackStep, time: number) => {
            const key = timelinePeriodOf(step, dayOfNumber(time))
            let low = 0
            let high = periods.length - 1
            while (low < high) {
                const middle = Math.ceil((low + high) / 2)
                if (periods[middle] <= key) low = middle
                else high = middle - 1
            }
            return low
        }
        // The frames just before (or at) and after a point in time, undefined while the data of the frame before is not
        // loaded. `waiting` is set if the data of the frame after is not loaded yet.
        const neighbors = (step: PlaybackStep, time: number): { previous?: Frame, next?: Frame, waiting?: boolean } | undefined => {
            const periods = periodsOf(step)
            const start = periodIndex(periods, step, time)
            let previous: Frame | undefined
            for (let i = start; i >= 0 && !previous; i--) {
                const data = loadedTimelineFrames(periods[i])
                if (!data) return undefined
                for (let bit = data.frames.length - 1; bit >= 0; bit--) {
                    if (data.frames[bit] <= time) {
                        previous = {key: data.key, bit, day: data.frames[bit]}
                        break
                    }
                }
            }
            let next: Frame | undefined
            for (let i = start; i < periods.length && !next; i++) {
                const data = loadedTimelineFrames(periods[i])
                if (!data) return {previous, waiting: true}
                const bit = data.frames.findIndex(day => day > time)
                if (bit !== -1) next = {key: data.key, bit, day: data.frames[bit]}
            }
            return {previous, next}
        }
        // Whether the data from a point in time to a later one is loaded
        const loadedUntil = (step: PlaybackStep, from: number, to: number) => {
            const periods = periodsOf(step)
            for (let i = periodIndex(periods, step, from); i < periods.length; i++) {
                if (!loadedTimelineFrames(periods[i])) return false
                if (i === periods.length - 1 || periods[i + 1] > timelinePeriodOf(step, dayOfNumber(to))) return true
            }
            return true
        }
        const preload = (step: PlaybackStep, from: number, to: number) => {
            const periods = periodsOf(step)
            const last = timelinePeriodOf(step, dayOfNumber(to))
            for (let i = periodIndex(periods, step, from); i < periods.length && periods[i] <= last; i++) {
                preloadTimelineFrames(periods[i])
            }
        }

        const firstDay = dayNumber(availableDays[0])
        const lastDay = dayNumber(availableDays[availableDays.length - 1])
        const latest = availableDays[availableDays.length - 1]
        let time = !selectedDate || selectedDate === latest || !availableDays.includes(selectedDate)
            ? firstDay
            : dayNumber(selectedDate)
        let buffering = false
        let previousTime: number | undefined
        let frame = 0
        startDay.current = selectedDate
        userPickedDay.current = false
        const show = (day: string) => {
            if (shownDay.current === day) return
            shownDay.current = day
            setPlaybackDay(day)
        }
        show(dayOfNumber(time))
        const setWaiting = (waiting: boolean) => {
            if (buffering === waiting) return
            buffering = waiting
            setBuffering(waiting)
        }

        const render = (now: number) => {
            frame = requestAnimationFrame(render)
            const elapsed = previousTime === undefined ? 0 : Math.min(now - previousTime, 250)
            previousTime = now
            const speed = speedRef.current
            const step = playbackStepOf(speed)
            preload(step, time, time + speed.daysPerSecond * preloadSeconds)

            // After waiting, the video only goes on once the next moments are loaded, so it does not stop again
            if (buffering && loadedUntil(step, time, time + speed.daysPerSecond * resumeSeconds)) setWaiting(false)
            let around = neighbors(step, time)
            if (!buffering && around) {
                let nextTime = Math.min(time + elapsed * speed.daysPerSecond / 1000, lastDay)
                let nextAround = neighbors(step, nextTime)
                if (nextAround?.waiting) {
                    // Goes on up to the last frame with data, then waits for the next one
                    nextTime = Math.max(time, Math.min(nextTime, nextAround.previous?.day ?? time))
                    nextAround = neighbors(step, nextTime)
                    setWaiting(true)
                }
                if (nextAround) {
                    time = nextTime
                    around = nextAround
                } else {
                    setWaiting(true)
                }
            } else if (!around) {
                setWaiting(true)
            }

            if (around) {
                const {previous, next} = around
                const weights = new Map<string, Float32Array>()
                const weigh = (entry: Frame, weight: number) => {
                    const values = weights.get(entry.key) ?? new Float32Array(32)
                    values[entry.bit] += weight
                    weights.set(entry.key, values)
                }
                if (previous && next && time > previous.day) {
                    const progress = (time - previous.day) / (next.day - previous.day)
                    weigh(previous, 1 - progress)
                    weigh(next, progress)
                } else if (previous ?? next) {
                    weigh((previous ?? next)!, 1)
                }
                if (previous) show(dayOfNumber(previous.day))
                const chunks = [...weights.entries()].filter(([key]) => {
                    if (renderer.has(key)) return true
                    const data = loadedTimelineFrames(key)
                    if (data) renderer.upload(key, data)
                    return data !== undefined
                }).map(([key, values]) => ({key, weights: values}))
                const zoom = map.getZoom()
                const scale = 256 * Math.pow(2, zoom)
                const origin = map.project(map.containerPointToLatLng([0, 0]), zoom)
                const {relayTypeColors, showRelayTypes} = settingsRef.current
                renderer.draw({
                    chunks,
                    originX: origin.x / scale,
                    originY: origin.y / scale,
                    scale,
                    colors: [relayTypeColors[RelayType.Other], relayTypeColors[RelayType.Guard], relayTypeColors[RelayType.Exit]],
                    visible: [showRelayTypes[RelayType.Other], showRelayTypes[RelayType.Guard], showRelayTypes[RelayType.Exit]],
                })
                if (time >= lastDay) {
                    // The latest day is reached
                    show(latest)
                    setPlaying(false)
                }
            }
        }
        frame = requestAnimationFrame(render)

        return () => {
            cancelAnimationFrame(frame)
            map.off("resize", resize)
            renderer.dispose()
            canvas.remove()
            container.classList.remove(playingClass)
            startDay.current = undefined
            setBuffering(false)
            setPlaybackDay(undefined)
            // Paused or at the end: the full map shows the day the video stopped at
            if (!userPickedDay.current && shownDay.current) setSelectedDate(shownDay.current)
            shownDay.current = undefined
        }
        // The selected day is read when the video starts, later changes stop it (see above)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [availableDays, map, playing, setBuffering, setPlaybackDay, setPlaying, setSelectedDate, setVideoPlayback, videoPlayback])

    return null
}
