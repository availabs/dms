import { DateStackEdit, DateStackView } from "./dateStack"

// WCDB date_stack column type — MONTH / DAY / WEEKDAY stacked, from a YYYY-MM-DD
// column. Bind it to the date and give it a `cellRowSpan` so it runs the height
// of the text beside it (the home page's event tile).
export default {
    EditComp: DateStackEdit,
    ViewComp: DateStackView,
    cardHints: {
        defaultHideHeader: true,
    },
}
