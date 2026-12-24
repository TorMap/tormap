import {useAtomValue} from "jotai";
import {FunctionComponent, useEffect, useRef} from "react";
import {describe, expect, it} from "vitest";
import {page} from "vitest/browser";

import {useDate} from "../../context/date-context";
import {deferred, mockBackend, reply} from "../../test/mock-backend";
import {renderWithProviders} from "../../test/render";
import {PlaybackControls} from "../date/PlaybackControls";
import {playbackDayAtom} from "../date/playback-atoms";
import {TimelinePlayback} from "../date/TimelinePlayback";
import {MapContainer} from "./map";
import {TimelineVideoLayer} from "./TimelineVideoLayer";

// 40 days in two months, so the video runs for less than 2 seconds at the default speed of a month per second
const days = [
    ...Array.from({length: 20}, (_, i) => `2024-01-${String(i + 1).padStart(2, "0")}`),
    ...Array.from({length: 20}, (_, i) => `2024-02-${String(i + 1).padStart(2, "0")}`),
]

// The frames of a period like the backend: every day, or the first day of each week (from Monday) or month
const framesOf = (step: string, period: string) => {
    const inPeriod = days.filter(day => {
        if (step === "day") return day.startsWith(period)
        if (step === "month") return day.startsWith(period)
        const quarter = Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1
        return `${day.slice(0, 4)}-Q${quarter}` === period
    })
    const groupOf = (day: string) => {
        if (step === "day") return day
        if (step === "month") return day.slice(0, 7)
        const date = new Date(`${day}T00:00:00Z`)
        date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7)
        return date.toISOString()
    }
    const frames = inPeriod.filter((day, i) => i === 0 || groupOf(inPeriod[i - 1]) !== groupOf(day))
    const all = frames.length === 32 ? -1 : (1 << frames.length) - 1
    return {
        step,
        period,
        frames,
        latitudes: [50, 40],
        longitudes: [8, -3],
        types: [2, 0],
        // The first relay is online in every frame, the second in every other frame
        online: [all, all & 0x55555555],
    }
}

const Harness: FunctionComponent<{ startDay: string }> = ({startDay}) => {
    const {setAvailableDays, selectedDate, setSelectedDate} = useDate()
    const playbackDay = useAtomValue(playbackDayAtom)
    const seeded = useRef(false)
    useEffect(() => {
        if (seeded.current) return
        seeded.current = true
        window.history.replaceState(null, "", `#day=${startDay}`)
        setAvailableDays(days)
    }, [setAvailableDays, startDay])
    return (
        <>
            <MapContainer center={[30, 0]} zoom={2} style={{width: 400, height: 300}}>
                <TimelineVideoLayer/>
            </MapContainer>
            <TimelinePlayback/>
            <PlaybackControls/>
            <output data-testid="selected-date">{selectedDate}</output>
            <output data-testid="playback-day">{playbackDay ?? "none"}</output>
            <button onClick={() => setSelectedDate(days[3])}>Select fourth day</button>
        </>
    )
}

const selectedDate = () => page.getByTestId("selected-date")
const playbackDay = () => page.getByTestId("playback-day")
const playButton = () => page.getByRole("button", {name: "Play timeline"})
const pauseButton = () => page.getByRole("button", {name: "Pause timeline"})
const videoCanvas = () => document.querySelector("canvas.timeline-video")

const timelinePath = /^\/v1\/timeline\/(day|week|month)\/([0-9Q-]+)$/
const mockTimeline = () => {
    mockBackend.onGet(timelinePath, ({match}) => framesOf(match![1], match![2]))
    // Hovering the play button loads the next day, in case playback falls back to day by day
    mockBackend.onGet(/^\/v1\/days\/[0-9-]+\/relays$/, [])
}
// Days requested apart from the next day, which is loaded when the pointer is over the play button
const dayRequests = (startDay: string) => [...new Set(mockBackend.requested)]
    .filter(url => url.startsWith("GET /v1/days/") && url !== `GET /v1/days/${days[days.indexOf(startDay) + 1]}/relays`)

describe("TimelineVideoLayer", () => {
    it("plays a month per second from the daily frames and selects the day it was paused at", async () => {
        mockTimeline()
        await renderWithProviders(<Harness startDay={"2024-01-01"}/>)
        await expect.element(selectedDate()).toHaveTextContent("2024-01-01")

        await playButton().click()
        await expect.poll(videoCanvas).not.toBeNull()
        // The video moved on by several days within a fraction of a second
        await expect.poll(() => days.indexOf(playbackDay().element().textContent ?? "")).toBeGreaterThan(2)
        // The full map data is not requested for the days the video shows
        expect(dayRequests("2024-01-01")).toEqual([])
        expect(page.getByTestId("selected-date").element().textContent).toBe("2024-01-01")
        expect(document.querySelector(".timeline-video-playing")).not.toBeNull()

        await pauseButton().click()
        await expect.element(playbackDay()).toHaveTextContent("none")
        const shown = selectedDate().element().textContent
        expect(shown).not.toBe("2024-01-01")
        expect(days).toContain(shown)
        expect(videoCanvas()).toBeNull()
        expect(document.querySelector(".timeline-video-playing")).toBeNull()
    })

    it("stops at the last day and selects it", async () => {
        mockTimeline()
        await renderWithProviders(<Harness startDay={"2024-02-10"}/>)
        await playButton().click()
        await expect.element(playButton(), {timeout: 3000}).toBeVisible()
        await expect.element(selectedDate()).toHaveTextContent("2024-02-20")
    })

    it("stops and keeps the day the user picks while playing", async () => {
        mockTimeline()
        await renderWithProviders(<Harness startDay={"2024-01-10"}/>)
        await playButton().click()
        await expect.poll(videoCanvas).not.toBeNull()

        await page.getByRole("button", {name: "Select fourth day"}).click()
        await expect.element(playButton()).toBeVisible()
        await new Promise(resolve => setTimeout(resolve, 300))
        await expect.element(selectedDate()).toHaveTextContent("2024-01-04")
    })

    it("downloads only the first day of each month at 2 years per second", async () => {
        mockTimeline()
        await renderWithProviders(<Harness startDay={"2024-01-01"}/>)
        const speed = page.getByRole("button", {name: /^Speed/})
        await speed.click()
        await speed.click()
        await expect.element(speed).toHaveAccessibleName("Speed: 2 years per second")

        await playButton().click()
        await expect.element(playButton(), {timeout: 3000}).toBeVisible()
        await expect.element(selectedDate()).toHaveTextContent("2024-02-20")
        expect(mockBackend.requested.filter(url => url.startsWith("GET /v1/timeline/"))).toEqual(["GET /v1/timeline/month/2024"])
    })

    it("waits for frames that are still loading instead of skipping them", async () => {
        mockTimeline()
        const february = deferred<void>()
        mockBackend.onGet("/v1/timeline/day/2024-02", async () => {
            await february.promise
            return framesOf("day", "2024-02")
        })
        await renderWithProviders(<Harness startDay={"2024-01-15"}/>)
        await playButton().click()

        // The video stops at the last day of January with data and shows that it is loading
        await expect.element(pauseButton()).toHaveAttribute("aria-busy", "true")
        await expect.element(playbackDay()).toHaveTextContent("2024-01-20")
        await new Promise(resolve => setTimeout(resolve, 300))
        expect(playbackDay().element().textContent).toBe("2024-01-20")

        february.resolve()
        await expect.element(pauseButton()).toHaveAttribute("aria-busy", "false")
        await expect.poll(() => playbackDay().element().textContent).toMatch(/^2024-02-/)
        await pauseButton().click()
    })

    it("waits before it requests frames again that failed to load", async () => {
        mockTimeline()
        let february: unknown = reply(503)
        mockBackend.onGet("/v1/timeline/day/2024-02", () => february)
        await renderWithProviders(<Harness startDay={"2024-01-15"}/>)
        await playButton().click()

        // The video waits at the last day of January, without sending a request per animation frame
        await expect.element(pauseButton()).toHaveAttribute("aria-busy", "true")
        const februaryRequests = () => mockBackend.requested.filter(url => url === "GET /v1/timeline/day/2024-02").length
        await new Promise(resolve => setTimeout(resolve, 500))
        expect(februaryRequests()).toBe(1)

        // Goes on once a later attempt succeeds
        february = framesOf("day", "2024-02")
        await expect.poll(() => playbackDay().element().textContent, {timeout: 8000}).toMatch(/^2024-02-/)
        expect(februaryRequests()).toBe(2)
    }, 15_000)

    it("plays day by day if the backend has no timeline frames", async () => {
        mockTimeline()
        mockBackend.onGet(/^\/v1\/timeline\//, reply(404))
        await renderWithProviders(<Harness startDay={"2024-01-01"}/>)

        await playButton().click()
        await expect.element(selectedDate()).toHaveTextContent("2024-01-02")
        expect(videoCanvas()).toBeNull()
        await pauseButton().click()
    })
})
