import {useSetAtom} from "jotai";
import {FunctionComponent, useEffect, useRef} from "react";
import {describe, expect, it} from "vitest";

import {useDate} from "../../context/date-context";
import {makeRelay} from "../../test/fixtures";
import {renderWithProviders} from "../../test/render";
import {relaySearchOnMapAtom} from "../dialogs/relay/relay-details-atoms";
import {OverlaySmall} from "./OverlaySmall";

// Stands in for the relay search dialog, which shows its results on the map
const ShowSearchOnMap = () => {
    const setRelaySearchOnMap = useSetAtom(relaySearchOnMapAtom)
    return <button onClick={() => setRelaySearchOnMap({search: "relay", relays: [makeRelay()]})}>Show search</button>
}

// 2024-02-03 is missing, e.g. because no consensus was archived that day
const days = ["2024-02-01", "2024-02-02", "2024-02-04", "2024-02-05"]

const SeedDays: FunctionComponent = () => {
    const {setAvailableDays, selectedDate} = useDate()
    const seeded = useRef(false)
    useEffect(() => {
        if (seeded.current) return
        seeded.current = true
        setAvailableDays(days)
    }, [setAvailableDays])
    return <output data-testid="selected-date">{selectedDate}</output>
}

describe("OverlaySmall", () => {
    it("has an accessible name for the settings dialog", async () => {
        const screen = await renderWithProviders(<OverlaySmall/>)

        await screen.getByRole("button", {name: "more settings"}).click()

        await expect.element(screen.getByRole("dialog", {name: "Settings"})).toBeVisible()
    })

    it("closes the settings when search results are shown on the map", async () => {
        const screen = await renderWithProviders(<><OverlaySmall/><ShowSearchOnMap/></>)

        await screen.getByRole("button", {name: "more settings"}).click()
        await expect.element(screen.getByRole("dialog")).toBeVisible()

        // The full screen dialog hides the rest of the page, so the button is clicked directly in the DOM
        const showSearch = screen.getByRole("button", {name: "Show search", includeHidden: true}).element() as HTMLButtonElement
        showSearch.click()

        await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument()
    })

    it("picks a day from the chip on the map, without opening the settings", async () => {
        const screen = await renderWithProviders(<><OverlaySmall/><SeedDays/></>)

        await screen.getByRole("button", {name: "Change day, 2024-02-05"}).click()
        await expect.element(screen.getByRole("gridcell", {name: "3", exact: true})).toBeDisabled()
        await screen.getByRole("gridcell", {name: "2", exact: true}).click()

        // One tap on a day selects it and closes the calendar
        await expect.element(screen.getByTestId("selected-date")).toHaveTextContent("2024-02-02")
        await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument()
        await expect.element(screen.getByRole("button", {name: "Change day, 2024-02-02"})).toBeVisible()
    })
})
