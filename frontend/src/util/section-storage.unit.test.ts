import {describe, expect, it} from "vitest";

import {parseExpandedSections} from "./section-storage";

describe("parseExpandedSections", () => {
    it.each([
        ["nothing is stored", null],
        ["invalid JSON", "{"],
        ["a non object", "[true]"],
        ["null", "null"],
    ])("returns no sections if %s", (_name, json) => {
        expect(parseExpandedSections(json)).toEqual({})
    })

    it("keeps opened and closed sections and drops other values", () => {
        expect(parseExpandedSections(JSON.stringify({"group-relays": false, "relay-flags": true, "map-stats": "yes"})))
            .toEqual({"group-relays": false, "relay-flags": true})
    })
})
