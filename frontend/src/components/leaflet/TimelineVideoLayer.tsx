import {useAtom, useAtomValue, useSetAtom} from "jotai";
import {FunctionComponent, useEffect, useRef} from "react";

import {useDate} from "../../context/date-context";
import {useSettings} from "../../context/settings-context";
import {RelayType} from "../../types/relay";
import {monthOfDay} from "../../util/api-v1";
import {upcomingPlaybackDays} from "../../util/playback";
import {
    isOnline,
    loadedTimelineMonth,
    preloadTimelineMonth,
    TimelineMonth,
    TimelineType
} from "../../util/timeline-months";
import {playbackDayAtom, playbackStepAtom, playingAtom, videoPlaybackAtom} from "../date/playback-atoms";
import {useMap} from "./map";

/**
 * Frames (days, weeks or months) shown per second while the timeline plays as a video
 */
export const videoFramesPerSecond = 24
// Relays that went offline fade out over about this time, so the map dissolves from frame to frame
const fadeOutMillis = 160
// How many upcoming frames have their months loaded ahead
const preloadedFrameCount = videoFramesPerSecond
// Radius of a relay dot in CSS pixels, about the size of the markers of the full map
const dotRadius = 2.5
// Shown while the video plays: the canvas of the video. Hidden: the layers of the full map.
const playingClass = "timeline-video-playing"

const typeOrder: Record<number, RelayType> = {
    [TimelineType.Exit]: RelayType.Exit,
    [TimelineType.Guard]: RelayType.Guard,
    [TimelineType.Other]: RelayType.Other,
}

const createDot = (color: string, pixelRatio: number): HTMLCanvasElement => {
    const size = Math.ceil(dotRadius * 2 * pixelRatio) + 2
    const dot = document.createElement("canvas")
    dot.width = size
    dot.height = size
    const context = dot.getContext("2d")!
    context.fillStyle = color
    context.beginPath()
    context.arc(size / 2, size / 2, dotRadius * pixelRatio, 0, 2 * Math.PI)
    context.fill()
    return dot
}

/**
 * Plays the timeline like a video: many days per second, drawn on one canvas from the compact monthly data, with
 * relays fading in and out between frames. The selected day only changes when playback stops, then the full map shows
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
    const videoPlayback = useAtomValue(videoPlaybackAtom)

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
        container.appendChild(canvas)
        container.classList.add(playingClass)
        const context = canvas.getContext("2d")!
        const pixelRatio = window.devicePixelRatio || 1

        let dots: Partial<Record<RelayType, HTMLCanvasElement>> = {}
        let dotColors = ""
        const dotFor = (type: number): HTMLCanvasElement | undefined => {
            const relayType = typeOrder[type] ?? RelayType.Other
            const {relayTypeColors, showRelayTypes} = settingsRef.current
            if (!showRelayTypes[relayType]) return undefined
            const colors = JSON.stringify(relayTypeColors)
            if (colors !== dotColors) {
                dots = {}
                dotColors = colors
            }
            return dots[relayType] ??= createDot(relayTypeColors[relayType], pixelRatio)
        }

        const resize = () => {
            const {x, y} = map.getSize()
            canvas.width = Math.round(x * pixelRatio)
            canvas.height = Math.round(y * pixelRatio)
        }
        resize()
        // Moving the map would smear the faded frames, so they are cleared
        const clear = () => context.clearRect(0, 0, canvas.width, canvas.height)
        map.on("resize", resize)
        map.on("move zoom", clear)

        const projectedOf = (month: TimelineMonth, zoom: number): Float32Array => {
            let projected = month.projected.get(zoom)
            if (!projected) {
                projected = new Float32Array(month.types.length * 2)
                for (let i = 0; i < month.types.length; i++) {
                    const point = map.project([month.latitudes[i], month.longitudes[i]], zoom)
                    projected[2 * i] = point.x
                    projected[2 * i + 1] = point.y
                }
                month.projected.set(zoom, projected)
            }
            return projected
        }

        const drawMonth = (month: TimelineMonth, alphaOf: (index: number) => number) => {
            const zoom = map.getZoom()
            const projected = projectedOf(month, zoom)
            const origin = map.project(map.containerPointToLatLng([0, 0]), zoom)
            const size = Math.ceil(dotRadius * 2 * pixelRatio) + 2
            for (let i = 0; i < month.types.length; i++) {
                const alpha = alphaOf(i)
                if (alpha <= 0) continue
                const x = (projected[2 * i] - origin.x) * pixelRatio - size / 2
                const y = (projected[2 * i + 1] - origin.y) * pixelRatio - size / 2
                if (x < -size || y < -size || x > canvas.width || y > canvas.height) continue
                const dot = dotFor(month.types[i])
                if (!dot) continue
                context.globalAlpha = Math.min(alpha, 1)
                context.drawImage(dot, x, y)
            }
            context.globalAlpha = 1
        }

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

        const preload = () => {
            const months = new Set<string>()
            for (const index of [from, ...upcomingPlaybackDays(availableDays, from, stepRef.current, preloadedFrameCount)]) {
                months.add(monthOfDay(availableDays[index]))
            }
            months.forEach(preloadTimelineMonth)
        }
        preload()

        const render = (time: number) => {
            frame = requestAnimationFrame(render)
            const elapsed = previousTime === undefined ? 0 : Math.min(time - previousTime, 250)
            previousTime = time
            const fromDay = availableDays[from]
            const toDay = to === undefined ? undefined : availableDays[to]
            const fromMonth = loadedTimelineMonth(monthOfDay(fromDay))
            const toMonth = toDay === undefined ? undefined : loadedTimelineMonth(monthOfDay(toDay))

            // Only move on once both days are loaded, so the video waits instead of showing gaps
            if (fromMonth && (toDay === undefined || toMonth)) {
                progress += elapsed * videoFramesPerSecond / 1000
                while (progress >= 1 && to !== undefined) {
                    from = to
                    to = upcomingPlaybackDays(availableDays, from, stepRef.current, 1)[0]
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

            // Fade the previous frames out
            context.globalCompositeOperation = "destination-out"
            context.fillStyle = `rgba(0, 0, 0, ${1 - Math.exp(-elapsed / fadeOutMillis)})`
            context.fillRect(0, 0, canvas.width, canvas.height)
            context.globalCompositeOperation = "source-over"

            const shownFrom = availableDays[from]
            const shownTo = to === undefined ? undefined : availableDays[to]
            const currentFromMonth = loadedTimelineMonth(monthOfDay(shownFrom))
            const currentToMonth = shownTo === undefined ? undefined : loadedTimelineMonth(monthOfDay(shownTo))
            if (currentFromMonth && currentFromMonth === currentToMonth) {
                drawMonth(currentFromMonth, i =>
                    (isOnline(currentFromMonth, i, shownFrom) ? 1 - progress : 0) +
                    (isOnline(currentFromMonth, i, shownTo!) ? progress : 0))
            } else {
                if (currentFromMonth) drawMonth(currentFromMonth, i => isOnline(currentFromMonth, i, shownFrom) ? 1 - progress : 0)
                if (currentToMonth) drawMonth(currentToMonth, i => isOnline(currentToMonth, i, shownTo!) ? progress : 0)
            }
        }
        frame = requestAnimationFrame(render)

        return () => {
            cancelAnimationFrame(frame)
            map.off("resize", resize)
            map.off("move zoom", clear)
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
    }, [availableDays, map, playing, setPlaybackDay, setPlaying, setSelectedDate, videoPlayback])

    return null
}
