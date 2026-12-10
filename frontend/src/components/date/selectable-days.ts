import {format, parseISO} from "date-fns";

import {useDate} from "../../context/date-context";
import {useDataCacheState} from "../../pwa/data-cache";
import {useOffline} from "../../util/online";

/**
 * The days a date picker offers: days with relay data, and offline only the days saved for offline use
 */
export function useSelectableDays() {
    const {availableDays} = useDate()
    const offline = useOffline()
    const [dataCache] = useDataCacheState(offline)
    const offlineDays = offline && dataCache?.enabled ? new Set(dataCache.dates) : undefined

    return {
        minDate: availableDays.length ? parseISO(availableDays[0]) : undefined,
        maxDate: availableDays.length ? parseISO(availableDays[availableDays.length - 1]) : undefined,
        shouldDisableDate: (date: Date) => {
            const day = format(date, "yyyy-MM-dd")
            return !availableDays.includes(day) || (offlineDays !== undefined && !offlineDays.has(day))
        },
    }
}
