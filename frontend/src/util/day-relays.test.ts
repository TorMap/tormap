import {describe, expect, it} from "vitest";

import {deferred, mockBackend, reply} from "../test/mock-backend";
import {clearDayRelays, loadDayRelays, loadedDayRelays, preloadDayRelays, storeDayRelaysWithTraffic} from "./day-relays";

const path = "/v1/days/2024-02-01/relays"

describe("day relays", () => {
    it("requests a day once and keeps it in memory", async () => {
        const response = deferred<unknown>()
        mockBackend.onGet(path, () => response.promise)

        preloadDayRelays("2024-02-01")
        const loading = loadDayRelays("2024-02-01")
        expect(loadedDayRelays("2024-02-01")).toBeUndefined()
        response.resolve([{fingerprint: "A".repeat(40), nickname: "alpha", country: "DE", lat: 0, long: 5, flags: []}])

        expect((await loading).relays.map(relay => relay.nickname)).toEqual(["alpha"])
        expect(loadedDayRelays("2024-02-01")?.relays).toHaveLength(1)
        expect(mockBackend.requested).toEqual([`GET ${path}`])

        clearDayRelays()
        expect(loadedDayRelays("2024-02-01")).toBeUndefined()
    })

    it("does not keep failed requests", async () => {
        let attempt = 0
        mockBackend.onGet(path, () => ++attempt === 1 ? reply(500) : [])

        await expect(loadDayRelays("2024-02-01")).rejects.toThrow()
        expect(loadedDayRelays("2024-02-01")).toBeUndefined()
        await expect(loadDayRelays("2024-02-01")).resolves.toEqual({relays: [], cachedAt: undefined})
        expect(attempt).toBe(2)
    })

    it("keeps the relays with their traffic once it was added", async () => {
        mockBackend.onGet(path, [{fingerprint: "A".repeat(40), nickname: "alpha", country: "DE", lat: 0, long: 5, flags: []}])
        // Days that are not in memory are ignored
        storeDayRelaysWithTraffic("2024-02-01", [])
        const {relays} = await loadDayRelays("2024-02-01")
        expect(loadedDayRelays("2024-02-01")?.withTraffic).toBeUndefined()

        storeDayRelaysWithTraffic("2024-02-01", [{...relays[0], writtenBytes: 7, readBytes: 5}])

        expect(loadedDayRelays("2024-02-01")?.withTraffic).toBe(true)
        expect(loadedDayRelays("2024-02-01")?.relays[0].writtenBytes).toBe(7)
        clearDayRelays()
    })
})
