// Datetime filter values: [year]-[month]-[day] [time], where each date part may be * (any) and is optional.
// A value names a period: "2025" is the year, "2025-11" the month, "2025-11-21 14:30" the minute. A period whose
// parts start at the year (such as "2025-*-*") is a contiguous range. A wildcard before a named part, such as "*-12"
// (month 12 of every year) or "*-*-15" (the 15th of every month), can only be expressed by its parts.

export type DatePattern = {
  year: number | null;
  month: number | null;
  day: number | null;
  time: { hour: number; minute: number; second: number | null } | null;
};

/** A half-open range of "YYYY-MM-DD HH:mm:ss" text: start is included, end is excluded. */
export type DateRange = { start: string; end: string };

export type DatePart = { fn: "Year" | "Month" | "Day"; value: number };

const PATTERN = /^(\*|\d{4})(?:-(\*|\d{1,2})(?:-(\*|\d{1,2}))?)?(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;

// Units of the period, as [years, months, days, hours, minutes, seconds] to add to its start.
const STEP = {
  year: [1, 0, 0, 0, 0, 0],
  month: [0, 1, 0, 0, 0, 0],
  day: [0, 0, 1, 0, 0, 0],
  minute: [0, 0, 0, 0, 1, 0],
  second: [0, 0, 0, 0, 0, 1],
} as const;

/** Reads a datetime filter value. Returns null when the text is not a datetime pattern; throws when it is one but invalid. */
export function parseDatePattern(text: string): DatePattern | null {
  const match = PATTERN.exec(text.trim());
  if (!match) return null;
  const part = (value: string | undefined) => (value === undefined || value === "*" ? null : Number(value));
  const pattern: DatePattern = {
    year: part(match[1]),
    month: part(match[2]),
    day: part(match[3]),
    time: match[4] === undefined
      ? null
      : { hour: Number(match[4]), minute: Number(match[5]), second: match[6] === undefined ? null : Number(match[6]) },
  };
  validate(pattern, text);
  return pattern;
}

function validate(pattern: DatePattern, text: string): void {
  const { year, month, day, time } = pattern;
  if (year === null && month === null && day === null)
    throw new Error(`Date filter "${text}" needs a year, month, or day.`);
  if (month !== null && (month < 1 || month > 12))
    throw new Error(`Date filter "${text}" has a month outside 1-12.`);
  if (day !== null) {
    // Leap years are checked only when the year is given; without it February allows 29 days.
    const daysInMonth = month === null ? 31 : new Date(Date.UTC(year ?? 2000, month, 0)).getUTCDate();
    if (day < 1 || day > daysInMonth) throw new Error(`Date filter "${text}" has a day that does not exist in that month.`);
  }
  if (time !== null) {
    if (year === null || month === null || day === null)
      throw new Error(`Date filter "${text}" needs a full date before the time.`);
    if (time.hour > 23 || time.minute > 59 || (time.second ?? 0) > 59)
      throw new Error(`Date filter "${text}" has a time outside 00:00:00-23:59:59.`);
  }
}

/**
 * The contiguous range a pattern names, or null when a wildcard comes before a named part. The range of a time is its
 * minute or second; the range of a date is its year, month, or day.
 */
export function dateRangeOf(pattern: DatePattern): DateRange | null {
  const { year, month, day, time } = pattern;
  if (year === null || (month === null && day !== null)) return null;

  const unit = time
    ? time.second === null ? "minute" : "second"
    : day !== null ? "day" : month !== null ? "month" : "year";
  const [y, m, d] = [year, (month ?? 1) - 1, day ?? 1];
  const [h, mi, s] = [time?.hour ?? 0, time?.minute ?? 0, time?.second ?? 0];
  const step = STEP[unit];
  const start = Date.UTC(y, m, d, h, mi, s);
  const end = Date.UTC(y + step[0], m + step[1], d + step[2], h + step[3], mi + step[4], s + step[5]);
  return { start: formatDateTime(start), end: formatDateTime(end) };
}

/** The named parts of a pattern that a wildcard does not leave out: year, month, and day as SQL date-part functions. */
export function datePartsOf(pattern: DatePattern): DatePart[] {
  const parts: DatePart[] = [];
  if (pattern.year !== null) parts.push({ fn: "Year", value: pattern.year });
  if (pattern.month !== null) parts.push({ fn: "Month", value: pattern.month });
  if (pattern.day !== null) parts.push({ fn: "Day", value: pattern.day });
  return parts;
}

function formatDateTime(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19).replace("T", " ");
}
