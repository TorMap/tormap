import {useAtom, useAtomValue, useSetAtom} from "jotai";
import {useEffect, useState} from "react";
import {describe, expect, it, vi} from "vitest";
import {page} from "vitest/browser";

import {useDate} from "../../../context/date-context";
import {useSettings} from "../../../context/settings-context";
import {RelayLocationDto, RelaySearchResultDto} from "../../../dto/relay";
import {fingerprintOf, makeRelay, makeRelayDetails, makeRelayIdentifier, makeSettings} from "../../../test/fixtures";
import {mockBackend, networkError, reply} from "../../../test/mock-backend";
import {renderWithProviders} from "../../../test/render";
import {RelayFlag, RelayType} from "../../../types/relay";
import {SnackbarMessage} from "../../../types/ui";
import {dayRelaysAtom, relaysForDetailsDialogAtom, relaySearchOnMapAtom, showRelayDetailsDialogAtom} from "./relay-details-atoms";
import {ResponsiveRelayDetailsDialog} from "./ResponsiveRelayDetailsDialog";

/**
 * Opens the dialog for the given relays, like a marker click on the map does, and exposes the settings it changes.
 */
const Harness = ({relays}: { relays: RelayLocationDto[] }) => {
    const setRelays = useSetAtom(relaysForDetailsDialogAtom)
    const setShow = useSetAtom(showRelayDetailsDialogAtom)
    const {settings} = useSettings()
    const {setSelectedDate} = useDate()
    const searchOnMap = useAtomValue(relaySearchOnMapAtom)
    useEffect(() => {
        setSelectedDate(day)
        setRelays(relays)
        setShow(true)
    }, [relays, setRelays, setSelectedDate, setShow])
    return (
        <>
            <ResponsiveRelayDetailsDialog/>
            <output aria-label="settings">{JSON.stringify({
                selectedFamily: settings.selectedFamily ?? null,
                sortFamily: settings.sortFamily,
                showRelayTypes: settings.showRelayTypes,
            })}</output>
            <output aria-label="search on map">{JSON.stringify(searchOnMap ? {
                search: searchOnMap.search,
                fingerprints: searchOnMap.relays.map(relay => relay.fingerprint),
            } : null)}</output>
        </>
    )
}


/**
 * Mounts the dialog only once it is opened for the first time, like LeafletLayers does
 */
const LazyHarness = ({relays}: { relays: RelayLocationDto[] }) => {
    const setRelays = useSetAtom(relaysForDetailsDialogAtom)
    const [show, setShow] = useAtom(showRelayDetailsDialogAtom)
    const [hasOpened, setHasOpened] = useState(false)
    if (show && !hasOpened) setHasOpened(true)
    return (
        <>
            <button onClick={() => {
                setRelays(relays)
                setShow(true)
            }}>Open</button>
            {hasOpened ? <ResponsiveRelayDetailsDialog/> : null}
        </>
    )
}

// The details of a relay are requested for the month of the selected day
const day = "2024-01-02"
const detailsPath = (n: number) => `/v1/relays/${fingerprintOf(n)}?month=2024-01`
const detailsPathPattern = /^\/v1\/relays\/([0-9A-F]{40})\?month=2024-01$/

const alpha = makeRelay({fingerprint: fingerprintOf(21), nickname: "alpha", flags: [RelayFlag.Exit], familyId: 7})
const bravo = makeRelay({fingerprint: fingerprintOf(22), nickname: "bravo", flags: [RelayFlag.Guard]})
const charlie = makeRelay({fingerprint: fingerprintOf(23), nickname: "charlie"})

const mockLocationWithThreeRelays = () => {
    mockBackend.onGet("/v1/autonomous-systems/2024-01", [{number: 24940, name: "Hetzner Online GmbH"}])
    mockBackend.onGet(detailsPathPattern, ({match}) => {
        const n = parseInt(match![1], 16)
        const nickname = {21: "alpha", 22: "bravo", 23: "charlie"}[n]
        return makeRelayDetails({nickname, fingerprint: match![1], familyId: n === 21 ? 7 : null})
    })
}

const settingsOutput = () => page.getByRole("status", {name: "settings"})

describe.each([
    ["large", 1400, 900],
    ["small", 500, 800],
])("ResponsiveRelayDetailsDialog on a %s screen", (_name, width, height) => {
    const open = async (relays: RelayLocationDto[]) => {
        await page.viewport(width, height)
        return renderWithProviders(<Harness relays={relays}/>, {settings: makeSettings()})
    }

    it("shows the details of a single relay without a list", async () => {
        mockBackend.onGet(detailsPath(21), makeRelayDetails({
            nickname: "alpha",
            fingerprint: fingerprintOf(21),
            address: "198.51.100.7",
            familyId: 7,
            confirmedFamilyMembers: [makeRelayIdentifier({nickname: "sibling", fingerprint: "SIB1"})],
        }))
        await open([alpha])

        await expect.element(page.getByRole("heading", {name: "Relay's nickname"})).toHaveTextContent("alpha")
        await expect.element(page.getByRole("link", {name: fingerprintOf(21)})).toBeVisible()
        await expect.element(page.getByRole("link", {name: "198.51.100.7"})).toBeVisible()
        await expect.element(page.getByRole("link", {name: "sibling (SIB1)"})).toBeVisible()
        await expect.element(page.getByLabelText("Nickname, fingerprint, AS or country")).not.toBeInTheDocument()
        expect(mockBackend.requested.filter(request => !request.endsWith("/months"))).toEqual([`GET ${detailsPath(21)}`])
    })

    it("has an accessible name for the dialog", async () => {
        mockLocationWithThreeRelays()
        await open([charlie, alpha, bravo])

        await expect.element(page.getByRole("dialog", {name: /\S/})).toBeVisible()
    })

    it("formats the relay's numbers and flags", async () => {
        mockBackend.onGet(detailsPath(21), makeRelayDetails({
            nickname: "alpha",
            uptime: 7200,
            bandwidthRate: 2_000_000,
            hibernating: true,
        }))
        await open([makeRelay({fingerprint: fingerprintOf(21), nickname: "alpha", flags: [RelayFlag.Exit, RelayFlag.Fast]})])

        await expect.element(page.getByText("2.00 hours")).toBeVisible()
        await expect.element(page.getByText("2.00 MB/s")).toBeVisible()
        await expect.element(page.getByText("Exit, Fast")).toBeVisible()
        await expect.element(page.getByText("Example AS (64500)")).toBeVisible()
    })

    it("lists the families the relay certified", async () => {
        mockBackend.onGet(detailsPath(21), makeRelayDetails({
            nickname: "alpha",
            familyKeys: ["ed25519:one", "ed25519:two"],
        }))
        await open([makeRelay({fingerprint: fingerprintOf(21), nickname: "alpha"})])

        await expect.element(page.getByText("Certified families")).toBeVisible()
        await expect.element(page.getByText("ed25519:one")).toBeVisible()
        await expect.element(page.getByText("ed25519:two")).toBeVisible()
    })

    it("lists several relays at one location and opens the chosen one", async () => {
        mockLocationWithThreeRelays()
        await open([charlie, alpha, bravo])

        await expect.element(page.getByRole("button", {name: "alpha"})).toBeVisible()
        await expect.element(page.getByRole("button", {name: "bravo"})).toBeVisible()
        await expect.element(page.getByRole("button", {name: "charlie"})).toBeVisible()
        // The relays of the day carry fingerprint and nickname, so the list needs no request
        expect(mockBackend.requested.filter(request => !request.startsWith("GET /v1/relays/"))).toEqual([])

        await page.getByRole("button", {name: "bravo"}).click()
        await expect.element(page.getByRole("link", {name: fingerprintOf(22)})).toBeVisible()
    })

    it("narrows the list by search and opens a single match", async () => {
        mockLocationWithThreeRelays()
        await open([alpha, bravo, charlie])
        await expect.element(page.getByRole("button", {name: "charlie"})).toBeVisible()

        const search = page.getByLabelText("Nickname, fingerprint, AS or country")
        if (width < 1200) {
            // On small screens the search lives in the list view, which is the first thing shown
            await expect.element(search).toBeVisible()
        }
        await search.fill("char")

        await expect.element(page.getByRole("button", {name: "alpha"})).not.toBeInTheDocument()
        await expect.element(page.getByRole("button", {name: "charlie"})).toBeVisible()
    })

    it("shows the search results on the map", async () => {
        mockLocationWithThreeRelays()
        await open([alpha, bravo, charlie])
        await expect.element(page.getByRole("button", {name: "charlie"})).toBeVisible()
        await expect.element(page.getByRole("button", {name: /on map/})).not.toBeInTheDocument()

        await page.getByLabelText("Nickname, fingerprint, AS or country").fill("a")
        await expect.element(page.getByRole("button", {name: "charlie"})).toBeVisible()
        await page.getByRole("button", {name: "Show 3 results on map"}).click()

        await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
        await expect.element(page.getByRole("status", {name: "search on map"}))
            .toHaveTextContent(JSON.stringify({search: "a", fingerprints: [21, 22, 23].map(fingerprintOf)}))
    })

    it("finds relays by fingerprint prefix, autonomous system and country and shows what matched", async () => {
        mockLocationWithThreeRelays()
        const hetzner = makeRelay({fingerprint: fingerprintOf(24), nickname: "delta", asNumber: 24940, country: "FI"})
        const swiss = makeRelay({fingerprint: "ABCDEF".padEnd(40, "0"), nickname: "echo", country: "CH"})
        await open([alpha, bravo, charlie, hetzner, swiss])
        const search = page.getByLabelText("Nickname, fingerprint, AS or country")
        if (width < 1200) await expect.element(search).toBeVisible()

        await search.fill("hetzner")
        await expect.element(page.getByText("Autonomous system: AS24940 Hetzner Online GmbH")).toBeVisible()
        await expect.element(page.getByRole("button", {name: /alpha/})).not.toBeInTheDocument()

        await search.fill("as24940")
        await expect.element(page.getByText("Autonomous system: AS24940 Hetzner Online GmbH")).toBeVisible()

        await search.fill("switz")
        await expect.element(page.getByText("Country: Switzerland")).toBeVisible()
        await expect.element(page.getByRole("button", {name: /delta/})).not.toBeInTheDocument()

        await search.fill("abcd")
        await expect.element(page.getByText(`Fingerprint: ${"ABCDEF".padEnd(40, "0")}`)).toBeVisible()
    })

    it("shows a message when nothing matches the search", async () => {
        mockLocationWithThreeRelays()
        await open([alpha, bravo, charlie])
        await page.getByLabelText("Nickname, fingerprint, AS or country").fill("zzz")

        await expect.element(page.getByText("No results found")).toBeVisible()
        await expect.element(page.getByRole("button", {name: /on map/})).not.toBeInTheDocument()
    })

    it("restricts the map to the relay's type", async () => {
        mockBackend.onGet(detailsPath(21), makeRelayDetails({nickname: "alpha"}))
        await open([alpha])
        await page.getByRole("button", {name: "select relay type"}).click()

        await expect.element(settingsOutput()).toHaveTextContent(
            JSON.stringify({
                selectedFamily: null,
                sortFamily: false,
                showRelayTypes: {[RelayType.Exit]: true, [RelayType.Guard]: false, [RelayType.Other]: false},
            })
        )
    })

    it("selects the relay's family on the map", async () => {
        mockBackend.onGet(detailsPath(21), makeRelayDetails({nickname: "alpha", familyId: 7}))
        await open([alpha])
        await page.getByRole("button", {name: "select family"}).first().click()

        await expect.poll(() => settingsOutput().element().textContent).toMatch(/"selectedFamily":7,"sortFamily":true/)
    })

    it("warns when the relays have no details", async () => {
        await open([makeRelay({hasDetails: false}), makeRelay({hasDetails: false})])

        await expect.element(page.getByText(SnackbarMessage.NoRelayDetails)).toBeVisible()
        expect(mockBackend.requested).toEqual([])
    })

    it("does not block the page when the relays have no details", async () => {
        // The app mounts the dialog the first time it is opened (see LeafletLayers), so it is mounted already open
        await renderWithProviders(<LazyHarness relays={[makeRelay({hasDetails: false})]}/>)
        await page.getByRole("button", {name: "Open"}).click()
        await expect.element(page.getByText(SnackbarMessage.NoRelayDetails)).toBeVisible()

        // A dialog, which was opened and closed again, must not leave its backdrop or scroll lock behind
        await expect.poll(() => document.querySelector(".MuiModal-root:not(.MuiPopper-root)")).toBeNull()
        expect(document.body.style.overflow).not.toBe("hidden")
    })

    it("reports failed details", async () => {
        mockBackend.onGet(detailsPath(21), () => networkError())
        await open([alpha])

        await expect.element(page.getByText(SnackbarMessage.ConnectionFailed)).toBeVisible()
    })
})

describe("ResponsiveRelayDetailsDialog on a small screen", () => {
    it("goes back from the details to the list", async () => {
        await page.viewport(500, 800)
        mockLocationWithThreeRelays()
        await renderWithProviders(<Harness relays={[alpha, bravo, charlie]}/>)

        await page.getByRole("button", {name: "bravo"}).click()
        await expect.element(page.getByRole("link", {name: fingerprintOf(22)})).toBeVisible()

        await page.getByRole("button", {name: "Back"}).click()
        await expect.element(page.getByRole("button", {name: "charlie"})).toBeVisible()
        await expect.element(page.getByRole("link", {name: fingerprintOf(22)})).not.toBeInTheDocument()
    })

    it("closes the dialog with Back from the list", async () => {
        await page.viewport(500, 800)
        mockLocationWithThreeRelays()
        await renderWithProviders(<Harness relays={[alpha, bravo]}/>)
        await expect.element(page.getByRole("button", {name: "alpha"})).toBeVisible()

        await page.getByRole("button", {name: "Back"}).click()
        await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
    })
})

describe("RelayList paging", () => {
    it("renders long lists in batches until every relay is shown", async () => {
        await page.viewport(1400, 900)
        const relays = Array.from({length: 120}, (_, index) =>
            makeRelay({fingerprint: fingerprintOf(1000 + index), nickname: `relay${String(index).padStart(3, "0")}`}))
        mockBackend.onGet(detailsPathPattern, ({match}) => makeRelayDetails({fingerprint: match![1]}))
        await renderWithProviders(<Harness relays={relays}/>)

        await expect.element(page.getByRole("button", {name: "relay000"})).toBeVisible()
        // The list only renders a batch at first and appends the next ones as its loader comes into view
        await vi.waitFor(() => {
            if (document.body.textContent?.includes("relay119")) return
            const loaders = document.querySelectorAll('[role="progressbar"]')
            loaders[loaders.length - 1]?.scrollIntoView()
            throw new Error("not every relay is rendered yet")
        }, {timeout: 5000})
        await expect.element(page.getByRole("progressbar")).not.toBeInTheDocument()
    })
})

describe("Months of a relay", () => {
    const availableDays = ["2023-12-15", "2024-01-02", "2024-03-01", "2024-03-09"]
    const months = [
        {month: "2023-12", day: "2023-12-15", nickname: "alpha-old", address: "192.0.2.1", bandwidthObserved: 1, platform: "Tor 0.4.7"},
        {month: "2024-01", day: "2024-01-02", nickname: "alpha", address: "192.0.2.1", bandwidthObserved: 1},
        {month: "2024-03", day: "2024-03-09", nickname: "alpha-march", address: "192.0.2.2", bandwidthObserved: 1},
    ]

    /**
     * Opens the dialog for alpha on 2024-01-02 and loads the relays of each newly selected day, like the map does
     */
    const MapHarness = () => {
        const setRelays = useSetAtom(relaysForDetailsDialogAtom)
        const setShow = useSetAtom(showRelayDetailsDialogAtom)
        const setDayRelays = useSetAtom(dayRelaysAtom)
        const {selectedDate, setSelectedDate, setAvailableDays} = useDate()
        useEffect(() => {
            setAvailableDays(availableDays)
            setSelectedDate(day)
            setRelays([alpha])
            setShow(true)
        }, [setAvailableDays, setRelays, setSelectedDate, setShow])
        useEffect(() => {
            if (!selectedDate || selectedDate === day) return
            const relay = makeRelay({fingerprint: fingerprintOf(21), nickname: `alpha on ${selectedDate}`, flags: [RelayFlag.Guard]})
            setDayRelays({day: selectedDate, relays: [relay]})
        }, [selectedDate, setDayRelays])
        return (
            <>
                <ResponsiveRelayDetailsDialog/>
                <output aria-label="selected day">{selectedDate}</output>
            </>
        )
    }

    const selectedDay = () => document.querySelector('output[aria-label="selected day"]')?.textContent

    const mockAlpha = () => {
        mockBackend.onGet(`/v1/relays/${fingerprintOf(21)}/months`, months)
        mockBackend.onGet(/^\/v1\/relays\/([0-9A-F]{40})\?month=(\d{4}-\d{2})$/, ({match}) =>
            makeRelayDetails({fingerprint: match![1], nickname: "alpha", day: `${match![2]}-02`}))
    }

    it("shows the months the relay was seen and the current one", async () => {
        await page.viewport(1400, 900)
        mockAlpha()
        await renderWithProviders(<MapHarness/>)

        await expect.element(page.getByText("Seen in 3 months (2023-12 to 2024-03)")).toBeVisible()
        await expect.element(page.getByRole("button", {name: "Previous month seen: 2023-12"})).toBeEnabled()
        await expect.element(page.getByRole("button", {name: "Next month seen: 2024-03"})).toBeEnabled()
        await expect.element(page.getByLabelText("2024-02 not seen")).toBeDisabled()
        expect(document.querySelector('[aria-current="date"]')?.getAttribute("aria-label")).toBe("Show 2024-01")
    })

    it("jumps to the next month and shows the relay as it was on that day", async () => {
        await page.viewport(1400, 900)
        mockAlpha()
        await renderWithProviders(<MapHarness/>)

        await page.getByRole("button", {name: "Next month seen: 2024-03"}).click()

        // The relay's descriptor day of that month, as the map has data for it
        await expect.poll(selectedDay).toBe("2024-03-09")
        await expect.element(page.getByRole("heading", {name: "Relay's nickname"})).toHaveTextContent("alpha on 2024-03-09")
        await expect.element(page.getByText("Guard", {exact: true})).toBeVisible()
        expect(mockBackend.requested).toContain(`GET /v1/relays/${fingerprintOf(21)}?month=2024-03`)
        await expect.element(page.getByRole("button", {name: "Previous month seen: 2024-01"})).toBeEnabled()
        await expect.element(page.getByRole("button", {name: "No later month seen"})).toBeDisabled()
        // The months are not downloaded again
        expect(mockBackend.requested.filter(request => request.endsWith("/months"))).toHaveLength(1)
    })

    it("jumps to a month from the overview", async () => {
        await page.viewport(500, 800)
        mockAlpha()
        await renderWithProviders(<MapHarness/>)

        await page.getByLabelText("Show 2023-12").click()

        await expect.poll(selectedDay).toBe("2023-12-15")
        await expect.element(page.getByRole("heading", {name: "Relay's nickname"})).toHaveTextContent("alpha on 2023-12-15")
    })

    it("hides the months when they can not be loaded", async () => {
        await page.viewport(1400, 900)
        mockAlpha()
        mockBackend.onGet(`/v1/relays/${fingerprintOf(21)}/months`, () => networkError())
        await renderWithProviders(<MapHarness/>)

        await expect.element(page.getByRole("heading", {name: "Relay's nickname"})).toHaveTextContent("alpha")
        await expect.element(page.getByText(/Seen in/)).not.toBeInTheDocument()
    })
})

describe("Search all dates", () => {
    const availableDays = ["2023-05-20", "2024-01-02", "2024-03-01", "2024-03-09"]
    const delta = fingerprintOf(30)
    const result = (overrides: Partial<RelaySearchResultDto> = {}): RelaySearchResultDto => ({
        fingerprint: delta,
        nickname: "delta",
        address: "198.51.100.4",
        autonomousSystemNumber: 24940,
        autonomousSystemName: "Hetzner Online GmbH",
        firstMonth: "2023-05",
        lastMonth: "2024-03",
        day: "2024-03-09",
        months: ["2023-05", "2024-03"],
        ...overrides,
    })

    /**
     * Opens the relay list of 2024-01-02 and loads the relays of each newly selected day, in which delta is the only one
     */
    const SearchHarness = () => {
        const setRelays = useSetAtom(relaysForDetailsDialogAtom)
        const setShow = useSetAtom(showRelayDetailsDialogAtom)
        const setDayRelays = useSetAtom(dayRelaysAtom)
        const {selectedDate, setSelectedDate, setAvailableDays} = useDate()
        useEffect(() => {
            setAvailableDays(availableDays)
            setSelectedDate(day)
            setRelays([alpha, bravo, charlie])
            setShow(true)
        }, [setAvailableDays, setRelays, setSelectedDate, setShow])
        useEffect(() => {
            if (!selectedDate || selectedDate === day) return
            const relays = selectedDate === "2024-03-09" ?
                [makeRelay({fingerprint: delta, nickname: `delta on ${selectedDate}`})] : []
            setDayRelays({day: selectedDate, relays})
        }, [selectedDate, setDayRelays])
        return (
            <>
                <ResponsiveRelayDetailsDialog/>
                <output aria-label="selected day">{selectedDate}</output>
            </>
        )
    }

    const selectedDay = () => document.querySelector('output[aria-label="selected day"]')?.textContent
    const searchPath = /^\/v1\/search\/relays\?(.*)$/

    const openSearch = async (term: string) => {
        await page.viewport(1400, 900)
        mockLocationWithThreeRelays()
        mockBackend.onGet(/^\/v1\/autonomous-systems\/\d{4}-\d{2}$/, [])
        mockBackend.onGet(/^\/v1\/relays\/[0-9A-F]{40}\/months$/, [])
        mockBackend.onGet(/^\/v1\/relays\/([0-9A-F]{40})\?month=(\d{4}-\d{2})$/, ({match}) =>
            makeRelayDetails({fingerprint: match![1], nickname: "delta", month: match![2]}))
        await renderWithProviders(<SearchHarness/>)
        await page.getByLabelText("Nickname, fingerprint, AS or country").fill(term)
        await page.getByRole("button", {name: "Search all dates"}).click()
    }

    it("finds a relay that is not on the map today and jumps to the latest day it was seen", async () => {
        const queries: string[] = []
        mockBackend.onGet(searchPath, ({match}) => {
            queries.push(match![1])
            return {relays: [result()], offset: 0, limit: 50, hasMore: false}
        })
        await openSearch("delta")

        const dialog = page.getByRole("dialog", {name: /^Search all dates/})
        await expect.element(dialog.getByText("Seen 2023-05 to 2024-03 (2 months), shows 2024-03-09")).toBeVisible()
        await expect.element(dialog.getByText("198.51.100.4 · AS24940 Hetzner Online GmbH")).toBeVisible()
        expect(queries).toEqual(["nickname=*delta*&limit=50&offset=0"])

        await dialog.getByRole("button", {name: /delta/}).click()

        await expect.poll(selectedDay).toBe("2024-03-09")
        await expect.element(page.getByRole("dialog", {name: /^Search all dates/})).not.toBeInTheDocument()
        await expect.element(page.getByRole("heading", {name: "Relay's nickname"})).toHaveTextContent("delta on 2024-03-09")
    })

    it("guesses the kind of search, can change it and loads more relays", async () => {
        const queries: string[] = []
        mockBackend.onGet(searchPath, ({match}) => {
            queries.push(match![1])
            const offset = Number(new URLSearchParams(match![1]).get("offset"))
            return offset === 0 ?
                {relays: [result()], offset, limit: 50, hasMore: true} :
                {
                    relays: [result({
                        fingerprint: fingerprintOf(31), nickname: "echo", day: "2023-05-02", months: ["2023-05"],
                        firstMonth: "2023-05", lastMonth: "2023-05",
                    })], offset, limit: 50, hasMore: false,
                }
        })
        await openSearch("192.0.2.")

        const dialog = page.getByRole("dialog", {name: /^Search all dates/})
        await expect.element(dialog.getByRole("button", {name: /delta/})).toBeVisible()
        expect(queries).toEqual(["address=192.0.2.&limit=50&offset=0"])

        await dialog.getByRole("button", {name: "Show more relays"}).click()
        // The descriptor day has no map data, so the latest day of that month is shown
        await expect.element(dialog.getByText("Seen 2023-05 (1 month), shows 2023-05-20")).toBeVisible()
        await expect.element(dialog.getByRole("button", {name: "Show more relays"})).not.toBeInTheDocument()
        expect(queries.at(-1)).toBe("address=192.0.2.&limit=50&offset=1")
    })

    it("lists relays without map data below a separator that says why they can not be opened", async () => {
        mockBackend.onGet(searchPath, {
            relays: [
                result({fingerprint: fingerprintOf(40), nickname: "oldrelay", day: "2006-06-10", months: ["2006-06"], firstMonth: "2006-06", lastMonth: "2006-06"}),
                result({nickname: "newrelay"}),
            ],
            offset: 0, limit: 50, hasMore: false,
        })
        await openSearch("oldrelay")
        const dialog = page.getByRole("dialog", {name: /^Search all dates/})
        await expect.element(dialog.getByText("Seen 2006-06 (1 month)", {exact: true})).toBeVisible()
        await expect.element(dialog.getByText(
            "Not on the map: these relays were only seen before the map starts on 2023-05-20, so they can not be opened.")).toBeVisible()
        await expect.element(dialog.getByRole("button", {name: /oldrelay/})).not.toBeInTheDocument()
        // The relay the map can show comes first, even though the server listed it second
        const items = [...document.querySelectorAll('[aria-label="Relays found"] li, [aria-label="Relays found"] [role="button"]')]
        expect(items[0].textContent).toContain("newrelay")
        const item = dialog.getByText("oldrelay", {exact: true}).element()
        expect(getComputedStyle(item.closest("li")!).opacity).toBe("1")
    })

    it("shows why the server rejected a search", async () => {
        mockBackend.onGet(searchPath, () => reply(400, {status: 400, message: "The fingerprint must be 4 to 40 hexadecimal characters."}))
        await openSearch("abc")
        const dialog = page.getByRole("dialog", {name: /^Search all dates/})
        await dialog.getByRole("combobox", {name: "Search by"}).click()
        await page.getByRole("option", {name: "Fingerprint"}).click()
        await expect.element(dialog.getByText("The fingerprint must be 4 to 40 hexadecimal characters.")).toBeVisible()
    })
})
