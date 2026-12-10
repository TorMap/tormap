export const sectionStorageKey = "tormap.expanded-sections.v1"

/**
 * Which settings sections the user opened (true) or closed (false). Sections the user never touched are missing and
 * keep their default.
 */
export type ExpandedSections = Record<string, boolean>

/**
 * Reads the stored sections. Values that are not booleans are ignored, so outdated or tampered storage can not break
 * the app.
 * @param json - The stored sections, null if none are stored
 */
export function parseExpandedSections(json: string | null): ExpandedSections {
    if (!json) return {}
    let stored: unknown
    try {
        stored = JSON.parse(json)
    } catch {
        return {}
    }
    if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return {}
    return Object.fromEntries(Object.entries(stored).filter(([, value]) => typeof value === "boolean")) as ExpandedSections
}

/**
 * Loads the sections from the browser's local storage, none if storage is unavailable
 */
export function loadExpandedSections(): ExpandedSections {
    try {
        return parseExpandedSections(window.localStorage.getItem(sectionStorageKey))
    } catch {
        return {}
    }
}

/**
 * Saves the sections to the browser's local storage. Fails silently, e.g. in private mode or when storage is full.
 */
export function saveExpandedSections(sections: ExpandedSections) {
    try {
        window.localStorage.setItem(sectionStorageKey, JSON.stringify(sections))
    } catch {
        // The sections are then only remembered until the page is reloaded
    }
}
