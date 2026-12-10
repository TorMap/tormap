import {atom, useAtom} from "jotai";
import {SyntheticEvent} from "react";

import {ExpandedSections, loadExpandedSections, saveExpandedSections} from "../../util/section-storage";

const storedSectionsAtom = atom<ExpandedSections | undefined>(undefined)

/**
 * The settings sections the user opened or closed, read from local storage on first use and saved on every change
 */
export const expandedSectionsAtom = atom(
    get => get(storedSectionsAtom) ?? loadExpandedSections(),
    (get, set, section: string, expanded: boolean) => {
        const sections = {...get(expandedSectionsAtom), [section]: expanded}
        set(storedSectionsAtom, sections)
        saveExpandedSections(sections)
    },
)

/**
 * Returns the props for an MUI Accordion that remembers whether the user left it open or closed, also after a reload.
 * They take a name for the section that stays the same between releases, and whether the section is open until the
 * user opens or closes it.
 */
export function useExpandedSections() {
    const [sections, setSection] = useAtom(expandedSectionsAtom)
    return (section: string, defaultExpanded = false) => ({
        expanded: sections[section] ?? defaultExpanded,
        onChange: (_event: SyntheticEvent, expanded: boolean) => setSection(section, expanded),
    })
}
