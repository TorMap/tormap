import {useAtom, useAtomValue, useSetAtom} from "jotai";
import {FunctionComponent, useEffect, useRef} from "react";

import {useDate} from "../../context/date-context";
import {useSettings} from "../../context/settings-context";
import {RelayType} from "../../types/relay";
import {monthOfDay} from "../../util/api-v1";
import {upcomingPlaybackDays} from "../../util/playback";
import {TimelineGlRenderer} from "../../util/timeline-gl";
import {loadedTimelineMonth, preloadTimelineMonth} from "../../util/timeline-months";
import {playbackDayAtom, playbackStepAtom, playingAtom, videoPlaybackAtom} from "../date/playback-atoms";
import {useMap} from "./map";

/**
 * Frames (days, weeks or months) shown per second while the timeline plays as a video
 */
export const videoFramesPerSecond = 24
// How many upcoming frames have their months loaded ahead
const preloadedFrameCount = videoFramesPerSecond
// Radius of a relay dot in CSS pixels, about the size of the markers of the full map
const dotRadius = 2.5
// Shown while the video plays: the canvas of the video. Hidden: the layers of the full map.
const playingClass = "timeline-video-playing"

const millisPerDay = 24 * 60 * 60 * 1000
// Days since 1970-01-01 of a day (YYYY-MM-DD), and back
const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / millisPerDay)
const dayOfNumber = (number: number) => new Date(number * millisPerDay).toISOString().slice(0, 10)
const dayOfMonth = (day: string) => Number(day.slice(8, 10))

/**
 * Plays the timeline like a video: many days per second, drawn with WebGL from the compact monthly data, with
 * relays fading in and out between frames (see TimelineGlRenderer). The selected day only changes when playback stops, then the full map shows
 * that day again. TimelinePlayback decides whether the timeline plays as a video.
 */
export const TimelineVideoLayer: FunctionComponent = () => {
    const map = useMap()

    // App context
    const {availableDays, selectedDate, setSelectedDate} = useDate()
    const {settings} = useSettings()

    // Atom state
    const [playing, setPlaying] = useAtom(playingAtom)
    const step = useAtomValue(playbackStepAtom)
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
    const stepRef = useRef(step)
    useEffect(() => {
        settingsRef.current = settings
        stepRef.current = step
    }, [settings, step])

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

        // Days with data per month, as bitmask (bit n = day n + 1), so days missing in the archive do not flicker
        const availableByMonth = new Map<string, number>()
        availableDays.forEach(day => {
            const month = monthOfDay(day)
            availableByMonth.set(month, (availableByMonth.get(month) ?? 0) | 1 << (dayOfMonth(day) - 1))
        })

        // The video moves from day `from` to day `to`, `progress` (0 to 1) of the way
        const lastIndex = availableDays.length - 1
        const selectedIndex = selectedDate ? availableDays.indexOf(selectedDate) : -1
        let from = selectedIndex === -1 || selectedIndex === lastIndex ? 0 : selectedIndex
        let to: number | undefined = upcomingPlaybackDays(availableDays, from, stepRef.current, 1)[0]
        let progress = 0
        let previousTime: number | undefined
        let frame = 0
        startDay.current = selectedDate
        userPickedDay.current = false
        shownDay.current = availableDays[from]
        setPlaybackDay(availableDays[from])

        // Months whose days are within the time window around the days from `fromDay` to `toDay`
        const monthsAround = (fromDay: string, toDay: string, window: number): string[] => {
            const months: string[] = []
            for (let number = dayNumber(fromDay) - Math.ceil(window); number <= dayNumber(toDay) + Math.ceil(window); number++) {
                const month = monthOfDay(dayOfNumber(number))
                if (availableByMonth.has(month) && !months.includes(month)) months.push(month)
            }
            return months
        }
        // Relays fade over about one frame, and over at least a day
        const windowOf = (fromIndex: number, toIndex: number | undefined) => toIndex === undefined
            ? 1
            : Math.max(1, (dayNumber(availableDays[toIndex]) - dayNumber(availableDays[fromIndex])) * 1.25)

        const preload = () => {
            const upcoming = upcomingPlaybackDays(availableDays, from, stepRef.current, preloadedFrameCount)
            const last = upcoming.length > 0 ? upcoming[upcoming.length - 1] : from
            monthsAround(availableDays[from], availableDays[last], windowOf(from, to)).forEach(preloadTimelineMonth)
        }
        preload()

        const uploaded = (month: string): boolean => {
            if (renderer.has(month)) return true
            const data = loadedTimelineMonth(month)
            if (!data) return false
            renderer.upload(month, data)
            return true
        }

        const render = (time: number) => {
            frame = requestAnimationFrame(render)
            const elapsed = previousTime === undefined ? 0 : Math.min(time - previousTime, 250)
            previousTime = time

            // Only move on once the data around both days is loaded, so the video waits instead of showing gaps
            const ready = (fromIndex: number, toIndex: number | undefined) =>
                monthsAround(availableDays[fromIndex], availableDays[toIndex ?? fromIndex], windowOf(fromIndex, toIndex))
                    .every(uploaded)
            if (ready(from, to)) {
                progress += elapsed * videoFramesPerSecond / 1000
                while (progress >= 1 && to !== undefined) {
                    const next = upcomingPlaybackDays(availableDays, to, stepRef.current, 1)[0]
                    if (!ready(to, next)) {
                        progress = 1
                        break
                    }
                    from = to
                    to = next
                    progress -= 1
                    shownDay.current = availableDays[from]
                    setPlaybackDay(availableDays[from])
                    preload()
                }
                if (to === undefined) {
                    // The latest day is reached
                    progress = 0
                    setPlaying(false)
                }
            }

            const window = windowOf(from, to)
            const now = dayNumber(availableDays[from]) +
                (to === undefined ? 0 : Math.min(progress, 1) * (dayNumber(availableDays[to]) - dayNumber(availableDays[from])))
            let weightSum = 0
            const chunks = monthsAround(availableDays[from], availableDays[from], window + 1).filter(uploaded).map(month => {
                const first = dayNumber(`${month}-01`)
                const available = availableByMonth.get(month) ?? 0
                for (let day = 0; day < 31; day++) {
                    const distance = Math.abs(first + day - now)
                    if (distance < window && (available & 1 << day) !== 0) weightSum += 1 - distance / window
                }
                return {key: month, time: now - first, available}
            })
            const zoom = map.getZoom()
            const scale = 256 * Math.pow(2, zoom)
            const origin = map.project(map.containerPointToLatLng([0, 0]), zoom)
            const {relayTypeColors, showRelayTypes} = settingsRef.current
            renderer.draw({
                chunks,
                window,
                weightSum,
                originX: origin.x / scale,
                originY: origin.y / scale,
                scale,
                colors: [relayTypeColors[RelayType.Other], relayTypeColors[RelayType.Guard], relayTypeColors[RelayType.Exit]],
                visible: [showRelayTypes[RelayType.Other], showRelayTypes[RelayType.Guard], showRelayTypes[RelayType.Exit]],
            })
        }
        frame = requestAnimationFrame(render)

        return () => {
            cancelAnimationFrame(frame)
            map.off("resize", resize)
            renderer.dispose()
            canvas.remove()
            container.classList.remove(playingClass)
            startDay.current = undefined
            setPlaybackDay(undefined)
            // Paused or at the end: the full map shows the day the video stopped at
            if (!userPickedDay.current && shownDay.current) setSelectedDate(shownDay.current)
            shownDay.current = undefined
        }
        // The selected day is read when the video starts, later changes stop it (see above)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [availableDays, map, playing, setPlaybackDay, setPlaying, setSelectedDate, setVideoPlayback, videoPlayback])

    return null
}
