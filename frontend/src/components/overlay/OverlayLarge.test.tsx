// The font of the app, as the width of the text depends on it
import "../../index.css";

import {useSetAtom} from "jotai";
import {FunctionComponent} from "react";
import {describe, expect, it} from "vitest";
import {page} from "vitest/browser";

import {makeRelay} from "../../test/fixtures";
import {mockBackend} from "../../test/mock-backend";
import {renderWithProviders} from "../../test/render";
import {relaySearchOnMapAtom} from "../dialogs/relay/relay-details-atoms";
import {filteredRelaysAtom} from "../leaflet/LeafletLayers";
import {trafficAnimationBasisAtom} from "../leaflet/TrafficAnimationLayer";
import {OverlayLarge} from "./OverlayLarge";

const ShowSearchOnMap: FunctionComponent<{ search: string }> = ({search}) => {
    const setRelaySearchOnMap = useSetAtom(relaySearchOnMapAtom)
    return <button onClick={() => setRelaySearchOnMap({search, relays: [makeRelay()]})}>Show search</button>
}

const SetAtoms: FunctionComponent = () => {
    const setRelays = useSetAtom(filteredRelaysAtom)
    const setBasis = useSetAtom(trafficAnimationBasisAtom)
    return (
        <>
            <button onClick={() => setRelays(new Array(10_068).fill(makeRelay()))}>Many relays</button>
            <button onClick={() => setBasis({
                bandwidthWeights: true, userEstimates: true, measuredTraffic: true, circuitsPerSecond: 1,
            })}>Start animation</button>
        </>
    )
}

describe("OverlayLarge", () => {
    it("shows the search button on one line with more than 10 000 relays", async () => {
        mockBackend.onGet("/v1/statistics/daily-counts", [])
        mockBackend.onGet("/v1/events", [])
        await renderWithProviders(<><OverlayLarge/><SetAtoms/></>)
        await page.getByRole("button", {name: "Many relays"}).click()
        const button = page.getByRole("button", {name: /^Search 10068 relays/})
        await expect.element(button).toBeVisible()
        await document.fonts.load("500 14px Roboto")

        // One line of text is about 37 pixels high with the padding, two are 61
        expect(button.element().getBoundingClientRect().height).toBeLessThan(45)
        // The text and the shortcut hint fit into the button
        expect(button.element().scrollWidth).toBeLessThanOrEqual(button.element().clientWidth)
    })

    it("keeps the timeline in place when the hint of the traffic animation appears above it", async () => {
        mockBackend.onGet("/v1/statistics/daily-counts", [])
        mockBackend.onGet("/v1/events", [])
        await renderWithProviders(<><OverlayLarge/><SetAtoms/></>)
        const timeline = () => document.querySelector(".MuiSlider-root")!.getBoundingClientRect()
        const before = timeline()

        await page.getByRole("button", {name: "Start animation"}).click()
        const hint = page.getByText("Simulated, not live")
        await expect.element(hint).toBeVisible()

        expect(timeline()).toEqual(before)
        expect(hint.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(before.top)
    })

    it("keeps the width of the settings when a limit info with a long text appears", async () => {
        mockBackend.onGet("/v1/statistics/daily-counts", [])
        mockBackend.onGet("/v1/events", [])
        const search = "a very long search text that would widen the settings panel if it was allowed to grow"
        await renderWithProviders(<><OverlayLarge/><ShowSearchOnMap search={search}/></>)
        const panel = () => page.getByRole("button", {name: /^Search \d+ relays/}).element().parentElement as HTMLElement
        const before = panel().getBoundingClientRect().width

        await page.getByRole("button", {name: "Show search"}).click()
        await expect.element(page.getByText(/Matching/)).toBeVisible()

        expect(panel().getBoundingClientRect().width).toBe(before)
    })
})
