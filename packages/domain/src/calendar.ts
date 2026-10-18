import type { BusinessCalendar, CalendarPolicy } from "./types.ts";
import { addCivilDays, formatYmd, isoWeekday, timeZoneOffsetMs, zonedCivilToUtc, zonedParts } from "./time.ts";

const HOLIDAY = /^\d{4}-\d{2}-\d{2}$/;
const STEP_LIMIT = 366 * 24 * 4;

export class InvalidCalendarError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidCalendarError";
  }
}

export function assertCalendar(calendar: CalendarPolicy): void {
  if (calendar.kind === "24x7") return;
  if (!Number.isInteger(calendar.startMinute) || !Number.isInteger(calendar.endMinute)) {
    throw new InvalidCalendarError("business minutes must be integers");
  }
  if (calendar.startMinute < 0 || calendar.endMinute > 24 * 60 || calendar.startMinute >= calendar.endMinute) {
    throw new InvalidCalendarError("business hours must be a same-day range");
  }
  const days = new Set(calendar.workingDays);
  if (days.size === 0 || calendar.workingDays.some((day) => !Number.isInteger(day) || day < 1 || day > 7)) {
    throw new InvalidCalendarError("working days must be ISO weekdays 1 through 7");
  }
  if (calendar.holidays.some((holiday) => !HOLIDAY.test(holiday))) {
    throw new InvalidCalendarError("holidays must be YYYY-MM-DD");
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: calendar.timeZone }).format(0);
  } catch {
    throw new InvalidCalendarError(`unknown time zone ${calendar.timeZone}`);
  }
}

/** Elapsed duration in the selected calendar. 24×7 uses real time. Business hours skip nights, weekends, and holidays. */
export function elapsedMs(startMs: number, endMs: number, calendar: CalendarPolicy): number {
  if (endMs <= startMs) return 0;
  if (calendar.kind === "24x7") return endMs - startMs;
  assertCalendar(calendar);
  return businessElapsedMs(startMs, endMs, calendar);
}

function businessElapsedMs(startMs: number, endMs: number, calendar: BusinessCalendar): number {
  const holidays = new Set(calendar.holidays);
  let cursor = startMs;
  let total = 0;
  let steps = 0;
  while (cursor < endMs) {
    if (++steps > STEP_LIMIT) throw new InvalidCalendarError("business calendar scan exceeded its step limit");
    const local = zonedParts(cursor, calendar.timeZone);
    const minuteOfDay = local.hour * 60 + local.minute;
    const intoMinute = local.second * 1000 + local.millisecond;
    const working = isWorking(local.isoWeekday, local.ymd, calendar, holidays);
    if (working && minuteOfDay >= calendar.startMinute && minuteOfDay < calendar.endMinute) {
      const msLeftInShift = (calendar.endMinute - minuteOfDay) * 60_000 - intoMinute;
      let slice = Math.min(msLeftInShift, endMs - cursor);
      if (timeZoneOffsetMs(cursor, calendar.timeZone) !== timeZoneOffsetMs(cursor + slice, calendar.timeZone)) {
        slice = Math.min(60_000 - intoMinute, slice);
      }
      total += slice;
      cursor += slice;
      continue;
    }
    const next = nextWorkingStartUtc(cursor, local.year, local.month, local.day, minuteOfDay, calendar, holidays);
    cursor = next <= cursor ? Math.min(cursor + 60_000, endMs) : Math.min(next, endMs);
  }
  return total;
}

function isWorking(isoDay: number, ymd: string, calendar: BusinessCalendar, holidays: ReadonlySet<string>): boolean {
  return calendar.workingDays.includes(isoDay) && !holidays.has(ymd);
}

function nextWorkingStartUtc(
  cursor: number,
  year: number,
  month: number,
  day: number,
  minuteOfDay: number,
  calendar: BusinessCalendar,
  holidays: ReadonlySet<string>,
): number {
  let cursorYear = year;
  let cursorMonth = month;
  let cursorDay = day;
  if (!(isWorking(isoWeekday(year, month, day), formatYmd(year, month, day), calendar, holidays) && minuteOfDay < calendar.startMinute)) {
    const next = addCivilDays(year, month, day, 1);
    cursorYear = next.year;
    cursorMonth = next.month;
    cursorDay = next.day;
  }
  for (let attempt = 0; attempt < 366; attempt += 1) {
    const ymd = formatYmd(cursorYear, cursorMonth, cursorDay);
    if (isWorking(isoWeekday(cursorYear, cursorMonth, cursorDay), ymd, calendar, holidays)) {
      const utc = zonedCivilToUtc(
        cursorYear,
        cursorMonth,
        cursorDay,
        Math.floor(calendar.startMinute / 60),
        calendar.startMinute % 60,
        0,
        0,
        calendar.timeZone,
      );
      if (utc > cursor) return utc;
    }
    const next = addCivilDays(cursorYear, cursorMonth, cursorDay, 1);
    cursorYear = next.year;
    cursorMonth = next.month;
    cursorDay = next.day;
  }
  return cursor;
}
