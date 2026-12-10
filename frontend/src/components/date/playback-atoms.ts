import {atom} from "jotai";

import {PlaybackSpeed, playbackSpeeds} from "../../util/playback";

/**
 * Whether the timeline plays, moving the selected day forward on its own
 */
export const playingAtom = atom(false)

/**
 * How much time the timeline covers per second while it plays, 1 month per second by default
 */
export const playbackSpeedAtom = atom<PlaybackSpeed>(playbackSpeeds[1])

/**
 * Whether the video waits for data, e.g. on a slow connection
 */
export const playbackBufferingAtom = atom(false)

/**
 * The day the map shows while the timeline plays as a video. The selected day only changes once playback stops, so
 * the full map data is not requested for every frame. Undefined while no video plays.
 */
export const playbackDayAtom = atom<string | undefined>(undefined)

/**
 * Whether the timeline plays as a video from the compact monthly data. False while it plays day by day instead, e.g.
 * with an older backend, offline or if the user prefers reduced motion. Undefined until playback started.
 */
export const videoPlaybackAtom = atom<boolean | undefined>(undefined)
