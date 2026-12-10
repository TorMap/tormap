import {useAtomValue, useSetAtom} from "jotai";
import {FunctionComponent, useEffect} from "react";
import {describe, expect, it} from "vitest";
import {page} from "vitest/browser";

import {useDate} from "../../context/date-context";
import {makeRelay} from "../../test/fixtures";
import {mockBackend, reply} from "../../test/mock-backend";
import {renderWithProviders} from "../../test/render";
import {RelayFlag} from "../../types/relay";
import {playingAtom} from "../date/playback-atoms";
import {MapContainer} from "./map";
import {TrafficAnimationHint} from "./TrafficAnimationHint";
import {TrafficAnimationLayer, trafficAnimationBasisAtom} from "./TrafficAnimationLayer";

const Day: FunctionComponent<{ day: string }> = ({day}) => {
    const {setAvailableDays} = useDate()
    useEffect(() => setAvailableDays([day]), [day, setAvailableDays])
    return null
}

const Basis = () => {
    const basis = useAtomValue(trafficAnimationBasisAtom)
    return <output aria-label="basis">{basis ? JSON.stringify(basis) : "none"}</output>
}

const Playing = () => {
    const setPlaying = useSetAtom(playingAtom)
    useEffect(() => setPlaying(true), [setPlaying])
    return null
}

const running = [RelayFlag.Running, RelayFlag.Valid]
const relays = [
    makeRelay({flags: [...running, RelayFlag.Guard], consensusWeight: 10, country: "DE", lat: 50, long: 8, writtenBytes: 86400e9}),
    makeRelay({flags: running, consensusWeight: 10, country: "FR", lat: 48, long: 2}),
    makeRelay({flags: [...running, RelayFlag.Exit], consensusWeight: 10, country: "NL", lat: 52, long: 5}),
]

const renderLayer = (enabled: boolean, playing = false) => renderWithProviders(
    <>
        {playing && <Playing/>}
        <Day day="2024-03-05"/>
        <MapContainer center={[30, 0]} zoom={3} style={{width: 600, height: 400}}>
            <TrafficAnimationLayer relays={relays}/>
        </MapContainer>
        <Basis/>
        <TrafficAnimationHint/>
    </>,
    {settings: {showTrafficAnimation: enabled}}
)

const canvas = () => document.querySelector("canvas[data-testid='traffic-animation']")

describe("TrafficAnimationLayer", () => {
    it("does nothing while it is off", async () => {
        await renderLayer(false)
        await expect.element(page.getByRole("status", {name: "basis"})).toHaveTextContent("none")
        expect(mockBackend.requested).toEqual([])
        expect(canvas()).toBeNull()
        expect(page.getByText("Simulated, not live").query()).toBeNull()
    })

    it("animates circuits based on the bandwidth weights, user estimates and traffic of the day", async () => {
        mockBackend.onGet("/v1/days/2024-03-05/bandwidth-weights", {day: "2024-03-05", scale: 10000, weights: {Wgg: 5000}})
        mockBackend.onGet("/v1/country-usage/2024-03-05", [{country: "DE", users: 1000, frac: 80}])
        await renderLayer(true)
        await expect.element(page.getByRole("status", {name: "basis"}))
            .toHaveTextContent('{"bandwidthWeights":true,"userEstimates":true,"measuredTraffic":true,"circuitsPerSecond":1}')
        expect(canvas()).not.toBeNull()
        // The map says that the animation is a simulation
        await expect.element(page.getByText("Simulated, not live")).toBeVisible()
    })

    it("falls back to consensus weights and countries with relays on early days", async () => {
        mockBackend.onGet("/v1/days/2024-03-05/bandwidth-weights", reply(404))
        mockBackend.onGet("/v1/country-usage/2024-03-05", [])
        await renderLayer(true)
        await expect.element(page.getByRole("status", {name: "basis"})).toHaveTextContent('{"bandwidthWeights":false,"userEstimates":false,"measuredTraffic":true,"circuitsPerSecond":1}')
    })

    it("pauses while the timeline plays", async () => {
        mockBackend.onGet("/v1/days/2024-03-05/bandwidth-weights", reply(404))
        mockBackend.onGet("/v1/country-usage/2024-03-05", [])
        await renderLayer(true, true)
        await expect.element(page.getByRole("status", {name: "basis"})).toHaveTextContent("none")
        expect(canvas()).toBeNull()
    })
})
