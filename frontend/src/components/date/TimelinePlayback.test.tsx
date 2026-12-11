import {FunctionComponent, useEffect, useRef} from "react";
import {describe, expect, it} from "vitest";
import {page, userEvent} from "vitest/browser";

import {useDate} from "../../context/date-context";
import {mockBackend, reply} from "../../test/mock-backend";
import {renderWithProviders} from "../../test/render";
import {loadDayRelays} from "../../util/day-relays";
import {KeyboardShortcuts} from "../keyboard/KeyboardShortcuts";
import {PlaybackControls} from "./PlaybackControls";
import {TimelinePlayback} from "./TimelinePlayback";

const days = ["2024-01-01", "2024-01-02", "2024-01-03", "2024-02-01", "2024-03-05"]

const Harness: FunctionComponent<{ startDay: string, showDay?: boolean }> = ({startDay, showDay}) => {
    const {setAvailableDays, selectedDate, setSelectedDate} = useDate()
    const seeded = useRef(false)
    useEffect(() => {
        if (seeded.current) return
        seeded.current = true
        window.history.replaceState(null, "", `#day=${startDay}`)
        setAvailableDays(days)
    }, [setAvailableDays, startDay])
    return (
        <>
            <TimelinePlayback/>
            <KeyboardShortcuts/>
            <PlaybackControls showDay={showDay}/>
            <output data-testid="selected-date">{selectedDate}</output>
            <button onClick={() => setSelectedDate(days[0])}>Select first day</button>
            <input aria-label="other field"/>
        </>
    )
}

const selectedDate = () => page.getByTestId("selected-date")
const playButton = () => page.getByRole("button", {name: "Play timeline"})
const pauseButton = () => page.getByRole("button", {name: "Pause timeline"})
// Playback shows each day for 700 ms
const slow = {timeout: 3000}

// Without timeline frames the timeline plays day by day, which these tests cover (see TimelineVideoLayer.test.tsx)
const mockNoTimeline = () => mockBackend.onGet(/^\/v1\/timeline\//, reply(404))
const mockDays = () => {
    mockNoTimeline()
    mockBackend.onGet(/^\/v1\/days\/[0-9-]+\/relays$/, [])
}

describe("TimelinePlayback", () => {
    it("plays day by day and stops at the last day", async () => {
        mockDays()
        await renderWithProviders(<Harness startDay={"2024-01-02"}/>)
        await expect.element(selectedDate()).toHaveTextContent("2024-01-02")

        await playButton().click()
        await expect.element(pauseButton()).toBeVisible()
        await expect.element(selectedDate()).toHaveTextContent("2024-01-03")
        await expect.element(selectedDate(), slow).toHaveTextContent("2024-02-01")
        await expect.element(selectedDate(), slow).toHaveTextContent("2024-03-05")
        await expect.element(playButton(), slow).toBeVisible()
    })

    it("keeps the current day when paused", async () => {
        mockDays()
        await renderWithProviders(<Harness startDay={"2024-01-01"}/>)
        await playButton().click()
        await expect.element(selectedDate()).toHaveTextContent("2024-01-02")
        await pauseButton().click()
        await expect.element(playButton()).toBeVisible()

        await new Promise(resolve => setTimeout(resolve, 1000))
        await expect.element(selectedDate()).toHaveTextContent("2024-01-02")
    })

    it("moves a month per step at the fastest speed", async () => {
        mockDays()
        await renderWithProviders(<Harness startDay={"2024-01-01"}/>)
        const speed = page.getByRole("button", {name: /^Speed/})
        await expect.element(speed).toHaveAccessibleName("Speed: 1 month per second")
        await speed.click()
        await expect.element(speed).toHaveAccessibleName("Speed: 6 months per second")
        await speed.click()
        await expect.element(speed).toHaveAccessibleName("Speed: 2 years per second")

        await playButton().click()
        await expect.element(selectedDate()).toHaveTextContent("2024-02-01")
        // 2024-03-01 has no data, so the next available day follows
        await expect.element(selectedDate(), slow).toHaveTextContent("2024-03-05")
        await expect.element(playButton(), slow).toBeVisible()
    })

    it("stops when the user selects another day", async () => {
        mockDays()
        await renderWithProviders(<Harness startDay={"2024-01-02"}/>)
        await playButton().click()
        await expect.element(selectedDate()).toHaveTextContent("2024-01-03")

        await page.getByRole("button", {name: "Select first day"}).click()
        await expect.element(playButton()).toBeVisible()
        await new Promise(resolve => setTimeout(resolve, 1000))
        await expect.element(selectedDate()).toHaveTextContent("2024-01-01")
    })

    it("starts over at the first day when played on the last day", async () => {
        mockDays()
        await renderWithProviders(<Harness startDay={"2024-03-05"}/>)
        await playButton().click()
        await expect.element(selectedDate()).toHaveTextContent("2024-01-01")
        await expect.element(pauseButton()).toBeVisible()
    })

    it("skips a day that is still loading if a later one is loaded", async () => {
        mockNoTimeline()
        // The next day never answers
        mockBackend.onGet("/v1/days/2024-01-02/relays", () => new Promise(() => undefined))
        mockBackend.onGet("/v1/days/2024-01-03/relays", [])
        mockBackend.onGet("/v1/days/2024-02-01/relays", [])
        await loadDayRelays("2024-01-03")
        await renderWithProviders(<Harness startDay={"2024-01-01"}/>)

        await playButton().click()
        await expect.element(selectedDate()).toHaveTextContent("2024-01-03")
    })

    it("loads the next day as soon as the pointer is over the play button", async () => {
        mockDays()
        await renderWithProviders(<Harness startDay={"2024-01-01"}/>)
        await playButton().hover()
        await expect.poll(() => mockBackend.requested).toContain("GET /v1/days/2024-01-02/relays")
    })

    it("plays and pauses with the space key unless a field has the focus", async () => {
        mockDays()
        await renderWithProviders(<Harness startDay={"2024-01-01"}/>)

        await page.getByRole("textbox", {name: "other field"}).click()
        await userEvent.keyboard(" ")
        await expect.element(playButton()).toBeVisible()

        ;(document.activeElement as HTMLElement).blur()
        await userEvent.keyboard(" ")
        await expect.element(pauseButton()).toBeVisible()
        await userEvent.keyboard(" ")
        await expect.element(playButton()).toBeVisible()
    })

    it("shows the selected day next to the buttons on small screens", async () => {
        mockDays()
        await renderWithProviders(<Harness startDay={"2024-01-02"} showDay={true}/>)
        await expect.element(page.getByText("2024-01-02", {exact: true}).first()).toBeVisible()
    })
})
