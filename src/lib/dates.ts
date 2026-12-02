const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

/** "Dec 3, 2026": one stable short date for stored ISO times. Never reads the clock. */
export const shortDate = (iso: string) => day.format(new Date(iso));
