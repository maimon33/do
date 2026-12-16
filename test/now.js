// A fixed "now" for fixture runs: today at 10:00 UTC (12:00–13:00 in Israel). Fixture dates are relative
// ({{ics:+0T2100}} = tonight, Israel time) and run() drops events that are over, so reading the real clock
// made these tests fail late in the evening — e.g. on a UTC CI runner after 21:00 UTC "tonight's" events had ended.
// Midday UTC is the same calendar day in UTC and Israel, so the result doesn't depend on the machine's TZ either.
export function fixtureNow() {
  const d = new Date();
  d.setUTCHours(10, 0, 0, 0);
  return d;
}
