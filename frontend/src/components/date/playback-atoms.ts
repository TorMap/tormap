import {atom} from "jotai";

import {PlaybackStep} from "../../util/playback";

/**
 * Whether the timeline plays, moving the selected day forward on its own
 */
export const playingAtom = atom(false)

/**
 * How far the timeline moves per step while it plays
 */
export const playbackStepAtom = atom<PlaybackStep>("day")
