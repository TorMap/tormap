import {atom} from "jotai";

import {RelayLocationDto} from "../../../dto/relay";
import {RelayIdentifierMatch} from "../../../types/relay";

/*
 State shared between the relay details dialog and the rest of the app. Kept apart from the dialog components, so that
 importing it does not pull the lazily loaded dialog into the main bundle.
 */

export const showRelayDetailsDialogAtom = atom(false);
export const relaysForDetailsDialogAtom = atom<RelayLocationDto[]>([]);

export interface RelaySearchOnMap {
    /**
     * The search term which found the relays
     */
    search: string

    /**
     * The relays found by the search
     */
    relays: RelayLocationDto[]
}

/**
 * If set, the map only shows the relays of this search
 */
export const relaySearchOnMapAtom = atom<RelaySearchOnMap | undefined>(undefined);

export const relayDetailsDialogSearchAtom = atom("");
export const relayDetailsDialogOrderAtom = atom<keyof RelayIdentifierMatch>("nickname");

/**
 * If set, the search field of the relay details dialog takes the focus as soon as it is shown
 */
export const focusRelaySearchAtom = atom(false);

/**
 * Opens the relay details dialog to search the given relays, starting with an empty search
 */
export const openRelaySearchAtom = atom(null, (_get, set, {relays, focusSearch = false}: {
    relays: RelayLocationDto[],
    focusSearch?: boolean
}) => {
    set(relaysForDetailsDialogAtom, relays)
    set(showRelayDetailsDialogAtom, true)
    set(relayDetailsDialogSearchAtom, "")
    set(focusRelaySearchAtom, focusSearch)
});

/**
 * The relays of the day the map shows, set once they are loaded
 */
export const dayRelaysAtom = atom<{ day: string, relays: RelayLocationDto[] } | undefined>(undefined);

/**
 * Set when the user jumps to another month of a relay: once the relays of `day` are loaded, the dialog shows the
 * relay as it was on that day
 */
export const followRelayAtom = atom<{
    fingerprint: string,
    day: string,
    /**
     * Tell the user if the relay is not on the map that day, e.g. after a jump from a search across all dates
     */
    notifyIfMissing?: boolean,
} | undefined>(undefined);

/**
 * If set, the search across all dates is shown, starting with this search term
 */
export const allDatesSearchAtom = atom<string | undefined>(undefined);
