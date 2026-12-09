import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {page} from "vitest/browser";

import {fingerprintOf, makeApiRelays} from "../../test/fixtures";
import {mockBackend} from "../../test/mock-backend";
import {renderWithProviders} from "../../test/render";
import {App} from "../App";

// Tiles are plain image requests to a CDN, which tests must not hit
vi.mock("../leaflet/map", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../leaflet/map")>()),
    TileLayer: () => null,
}))

const days = ["2024-01-01", "2024-01-02"]

describe("Day comparison", () => {
    beforeEach(() => {
        mockBackend.onGet("/v1/statistics/daily-counts", [])
        mockBackend.onGet("/v1/autonomous-systems/2024-01", [])
        mockBackend.onGet("/v1/days", days)
        mockBackend.onGet(/^\/v1\/days\/[\d-]+\/traffic$/, [])
        const kept = makeApiRelays(1, {fingerprint: fingerprintOf(9001), lat: 10, long: 10})
        const moved = {...kept[0], fingerprint: fingerprintOf(9002)}
        mockBackend.onGet("/v1/days/2024-01-01/relays", [
            ...kept, moved, ...makeApiRelays(2, {country: "FR"}),
        ])
        mockBackend.onGet("/v1/days/2024-01-02/relays", [
            ...kept, {...moved, lat: 20}, ...makeApiRelays(3, {country: "NL"}),
        ])
    })

    afterEach(() => {
        window.history.replaceState(null, "", window.location.pathname)
    })

    it("compares the two days of a permalink and closes the comparison again", async () => {
        window.history.replaceState(null, "", "#day=2024-01-02&compare=2024-01-01")
        await renderWithProviders(<App/>)

        const legend = page.getByRole("region", {name: "Comparison legend"})
        await expect.element(legend.getByText("2024-01-01 → 2024-01-02")).toBeVisible()
        await expect.element(legend.getByText("Appeared")).toBeVisible()
        expect(legend.element().textContent).toContain("Appeared3")
        expect(legend.element().textContent).toContain("Disappeared2")
        expect(legend.element().textContent).toContain("Moved1")

        await legend.getByRole("button", {name: "Stop comparing"}).click()
        await expect.element(legend).not.toBeInTheDocument()
        expect(window.location.hash).toBe("#day=2024-01-02")
    })

    it("shows no legend without a second day", async () => {
        await renderWithProviders(<App/>)
        await vi.waitFor(() => expect(mockBackend.requested).toContain("GET /v1/days/2024-01-02/relays"))
        await expect.element(page.getByRole("region", {name: "Comparison legend"})).not.toBeInTheDocument()
        expect(mockBackend.requested).not.toContain("GET /v1/days/2024-01-01/relays")
    })
})
