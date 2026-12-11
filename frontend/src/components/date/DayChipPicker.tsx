import {CalendarMonth as CalendarIcon} from "@mui/icons-material";
import {Button} from "@mui/material";
import {useForkRef} from "@mui/material/utils";
import {DatePickerFieldProps, LocalizationProvider, MobileDatePicker} from "@mui/x-date-pickers";
import {AdapterDateFns} from "@mui/x-date-pickers/AdapterDateFns";
import {usePickerContext} from "@mui/x-date-pickers/hooks";
import {format, isValid, parseISO} from "date-fns";
import {enCA} from "date-fns/locale";
import {FunctionComponent} from "react";

import {useDate} from "../../context/date-context";
import {useSelectableDays} from "./selectable-days";

interface Props {
    /**
     * The day the button shows, e.g. the day a playing timeline is at
     */
    shownDay: string
}

/**
 * Shows the day as a button instead of a text field, so a tap opens the calendar. The props of the field are meant for
 * a text field, so the button takes none of them.
 */
const DayButtonField: FunctionComponent<DatePickerFieldProps> = () => {
    const pickerContext = usePickerContext<Date | null>()
    const ref = useForkRef(pickerContext.triggerRef, pickerContext.rootRef)
    const day = pickerContext.value && isValid(pickerContext.value) ? format(pickerContext.value, "yyyy-MM-dd") : ""

    return (
        <Button
            ref={ref}
            className={pickerContext.rootClassName}
            aria-label={`Change day, ${day}`}
            aria-haspopup={"dialog"}
            onClick={() => pickerContext.setOpen(open => !open)}
            size={"small"}
            // The icon tells that the day can be changed here
            endIcon={<CalendarIcon sx={{fontSize: "16px !important", opacity: 0.7}}/>}
            sx={{minWidth: 0, px: 0.75, color: "text.primary", fontVariantNumeric: "tabular-nums", textTransform: "none", whiteSpace: "nowrap"}}
        >
            {day}
        </Button>
    )
}

/**
 * The day on the small screen's timeline chip. Tapping it opens a calendar to pick another day, without going through
 * the settings.
 */
export const DayChipPicker: FunctionComponent<Props> = ({shownDay}) => {
    const {selectedDate, setSelectedDate} = useDate()
    const {minDate, maxDate, shouldDisableDate} = useSelectableDays()

    const selectDay = (date: Date | null) => {
        if (!date || !isValid(date)) return
        const day = format(date, "yyyy-MM-dd")
        if (day !== selectedDate && !shouldDisableDate(date)) setSelectedDate(day)
    }

    return (
        <LocalizationProvider dateAdapter={AdapterDateFns} adapterLocale={enCA}>
            <MobileDatePicker
                value={parseISO(shownDay)}
                onAccept={selectDay}
                // A tap on a day is the choice, so no confirm button is needed
                closeOnSelect
                minDate={minDate}
                maxDate={maxDate}
                shouldDisableDate={shouldDisableDate}
                views={["year", "month", "day"]}
                openTo={"day"}
                slots={{field: DayButtonField}}
                slotProps={{actionBar: {actions: ["cancel"]}}}
            />
        </LocalizationProvider>
    )
}
