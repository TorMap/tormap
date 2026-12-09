import {useAtomValue} from "jotai";
import {useEffect} from "react";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

import {useDate} from "../../context/date-context";
import {makeApiRelays} from "../../test/fixtures";
import {deferred, mockBackend, networkError, reply} from "../../test/mock-backend";
import {renderWithProviders} from "../../test/render";
import {SnackbarMessage} from "../../types/ui";
import {filteredRelaysAtom} from "./LeafletLayers";
import {LeafletWorldMap} from "./LeafletWorldMap";

import {page} from "vitest/browser";

// Tiles are plain image requests to a CDN, which tests must not hit
vi.mock("./map", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./map")>()),
    TileLayer: () => null,
}))

const days = ["2024-01-01", "2024-01-02"]

/**
 * Provides the available days like `App` does, lets the test pick another one, and shows what the map filtered.
 */
const Harness = ({availableDays, setIsLoading}: { availableDays: string[], setIsLoading: (b: boolean) => void }) => {
    const {setAvailableDays, setSelectedDate} = useDate()
    const filteredRelays = useAtomValue(filteredRelaysAtom)
    useEffect(() => setAvailableDays(availableDays), [availableDays, setAvailableDays])
    return (
        <>
            <LeafletWorldMap setIsLoading={setIsLoading}/>
            {/* The map covers the whole viewport, so the controls have to sit above it */}
            <div style={{position: "fixed", top: 0, left: 0, zIndex: 10000}}>
                <button onClick={() => setSelectedDate("2024-01-01")}>pick first day</button>
                <span>{`shown=${filteredRelays.length}`}</span>
            </div>
        </>
    )
}

describe("LeafletWorldMap", () => {
    beforeEach(() => {
        mockBackend.onGet(/^\/v1\/days\/[\d-]+\/traffic$/, [])
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    it("loads the latest available day and draws its relays", async () => {
        mockBackend.onGet("/v1/days/2024-01-02/relays", makeApiRelays(3))
        const setIsLoading = vi.fn()
        const screen = await renderWithProviders(<Harness availableDays={days} setIsLoading={setIsLoading}/>)

        await expect.element(screen.getByText("shown=3")).toBeVisible()
        // The traffic is requested once the day stayed selected for a moment
        await vi.waitFor(() => expect(mockBackend.requested)
            .toEqual(["GET /v1/days/2024-01-02/relays", "GET /v1/days/2024-01-02/traffic"]))
        expect(setIsLoading.mock.calls.map(([loading]) => loading)).toEqual([true, false])
    })

    it("does not request anything without available days", async () => {
        const screen = await renderWithProviders(<Harness availableDays={[]} setIsLoading={vi.fn()}/>)

        await expect.element(screen.getByText("shown=0")).toBeVisible()
        expect(mockBackend.requested).toEqual([])
    })

    it("tells the user when the day can not be loaded", async () => {
        mockBackend.onGet("/v1/days/2024-01-02/relays", () => networkError())
        const setIsLoading = vi.fn()
        const screen = await renderWithProviders(<Harness availableDays={days} setIsLoading={setIsLoading}/>)

        await expect.element(page.getByText(SnackbarMessage.ConnectionFailed)).toBeVisible()
        await expect.element(screen.getByText("shown=0")).toBeVisible()
        expect(setIsLoading).toHaveBeenLastCalledWith(false)
    })

    it("loads the day once the browser is online again", async () => {
        const onLine = vi.spyOn(Navigator.prototype, "onLine", "get").mockReturnValue(false)
        let attempts = 0
        mockBackend.onGet("/v1/days/2024-01-02/relays", () => ++attempts === 1 ? networkError() : makeApiRelays(2))
        const screen = await renderWithProviders(<Harness availableDays={days} setIsLoading={vi.fn()}/>)

        await expect.element(page.getByText(SnackbarMessage.Offline)).toBeVisible()
        expect(page.getByText(SnackbarMessage.ConnectionFailed).query()).toBeNull()

        onLine.mockReturnValue(true)
        window.dispatchEvent(new Event("online"))

        await expect.element(screen.getByText("shown=2")).toBeVisible()
        await expect.element(page.getByText(SnackbarMessage.Offline)).not.toBeInTheDocument()
        expect(attempts).toBe(2)
        onLine.mockRestore()
    })

    it("shows the country borders instead of the map tiles while offline", async () => {
        const onLine = vi.spyOn(Navigator.prototype, "onLine", "get").mockReturnValue(true)
        await renderWithProviders(<Harness availableDays={[]} setIsLoading={vi.fn()}/>)
        // The map prefers canvas, so the borders are drawn on a canvas in their own pane
        const borders = () => document.querySelector(".leaflet-offlineBasemap-pane canvas") !== null
        expect(borders()).toBe(false)

        onLine.mockReturnValue(false)
        window.dispatchEvent(new Event("offline"))
        await expect.poll(borders, {timeout: 5000}).toBe(true)

        onLine.mockReturnValue(true)
        window.dispatchEvent(new Event("online"))
        await expect.poll(borders).toBe(false)
        onLine.mockRestore()
    })

    it("ignores the answer of an outdated request", async () => {
        // The map identifies requests by timestamp, so the clock must advance between selections
        vi.useFakeTimers({toFake: ["Date"]})
        vi.setSystemTime(new Date("2024-02-01T00:00:00Z"))
        const latest = deferred<unknown>()
        const first = deferred<unknown>()
        mockBackend.onGet("/v1/days/2024-01-02/relays", () => latest.promise)
        mockBackend.onGet("/v1/days/2024-01-01/relays", () => first.promise)
        const screen = await renderWithProviders(<Harness availableDays={days} setIsLoading={vi.fn()}/>)
        // The traffic is only requested after the relays of a day were shown
        await vi.waitFor(() => expect(mockBackend.requested).toHaveLength(1))

        // The user picks another day while the first request is still running
        vi.setSystemTime(new Date("2024-02-01T00:00:01Z"))
        await screen.getByRole("button", {name: "pick first day"}).click()
        await vi.waitFor(() => expect(mockBackend.requested).toHaveLength(2))

        first.resolve(makeApiRelays(1))
        await expect.element(screen.getByText("shown=1")).toBeVisible()

        latest.resolve(makeApiRelays(5))
        await new Promise(resolve => setTimeout(resolve, 50))
        await expect.element(screen.getByText("shown=1")).toBeVisible()
    })

    it("adds the traffic of the day to its relays once it arrived", async () => {
        const relays = makeApiRelays(2)
        mockBackend.onGet("/v1/days/2024-01-02/relays", relays)
        mockBackend.onGet("/v1/days/2024-01-02/traffic", [{fingerprint: relays[0].fingerprint, readBytes: 5, writtenBytes: 7}])
        const screen = await renderWithProviders(<TrafficHarness/>)
        await expect.element(screen.getByText("written=7")).toBeVisible()
    })

    it("shows the relays without traffic if the backend has none", async () => {
        mockBackend.onGet("/v1/days/2024-01-02/relays", makeApiRelays(2))
        mockBackend.onGet("/v1/days/2024-01-02/traffic", reply(404))
        const screen = await renderWithProviders(<TrafficHarness/>)
        await expect.element(screen.getByText("shown=2")).toBeVisible()
        await expect.element(screen.getByText("written=0")).toBeVisible()
    })
})

const TrafficHarness = () => {
    const filteredRelays = useAtomValue(filteredRelaysAtom)
    const written = filteredRelays.reduce((sum, relay) => sum + (relay.writtenBytes ?? 0), 0)
    return <>
        <Harness availableDays={days} setIsLoading={() => undefined}/>
        <span style={{position: "fixed", top: 40, left: 0, zIndex: 10000}}>{`written=${written}`}</span>
    </>
}
