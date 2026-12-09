import {describe, expect, it} from "vitest";

import {deferred, mockBackend, reply} from "../test/mock-backend";
import {clearDayRelays, loadDayRelays, loadedDayRelays, preloadDayRelays} from "./day-relays";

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
})
