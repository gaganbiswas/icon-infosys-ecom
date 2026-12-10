/** Dates for people, in India Standard Time (§15.3): "3 Dec 2026". */
const DATE = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});

export function formatDate(iso: string): string {
  return DATE.format(new Date(iso));
}
