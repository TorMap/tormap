import {atom} from "jotai";

import {GroupChange, RelayDiff} from "../../util/day-comparison";

/*
 The comparison of the selected day with a second day, computed by the map layer and shown by the comparison panel
 and the legend. Kept apart from the components, so importing it does not pull them into another chunk.
 */

export interface DayComparison {
    /**
     * The earlier of the two days
     */
    earlier: string

    /**
     * The later of the two days
     */
    later: string

    diff: RelayDiff
    countryChanges: GroupChange<string>[]
    autonomousSystemChanges: GroupChange<number>[]
}

/**
 * Undefined while no days are compared or the second day is still loading
 */
export const dayComparisonAtom = atom<DayComparison | undefined>(undefined)
