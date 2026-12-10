import {CRS, latLng} from "leaflet";
import {describe, expect, it} from "vitest";

import {mercator} from "./timeline-gl";

describe("mercator", () => {
    it("matches Leaflet's Web Mercator projection", () => {
        for (const [lat, lng] of [[0, 0], [50.11, 8.68], [-33.87, 151.2], [84, -179], [-84, 179]]) {
            const point = CRS.EPSG3857.latLngToPoint(latLng(lat, lng), 0)
            const [x, y] = mercator(lat, lng)
            expect(x * 256).toBeCloseTo(point.x, 6)
            expect(y * 256).toBeCloseTo(point.y, 6)
        }
    })
})
