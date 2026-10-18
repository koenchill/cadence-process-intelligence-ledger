import assert from "node:assert/strict";
import { test } from "node:test";
import { elapsedMs, InvalidCalendarError } from "../src/calendar.ts";
import { zonedCivilToUtc } from "../src/time.ts";
import type { BusinessCalendar } from "../src/types.ts";

const EASTERN: BusinessCalendar = {
  kind: "business",
  timeZone: "America/New_York",
  workingDays: [1, 2, 3, 4, 5],
  startMinute: 9 * 60,
  endMinute: 17 * 60,
  holidays: [],
};

function at(ymd: string, hhmm: string, timeZone: string): number {
  const [year, month, day] = ymd.split("-").map(Number);
  const [hour, minute] = hhmm.split(":").map(Number);
  if (year === undefined || month === undefined || day === undefined || hour === undefined || minute === undefined) {
    throw new Error(`bad civil time ${ymd} ${hhmm}`);
  }
  return zonedCivilToUtc(year, month, day, hour, minute, 0, 0, timeZone);
}

test("weekday business hours equal the shift length", () => {
  const start = at("2026-01-05", "09:00", "America/New_York");
  const end = at("2026-01-05", "17:00", "America/New_York");
  assert.equal(elapsedMs(start, end, EASTERN), 8 * 3_600_000);
  assert.equal(elapsedMs(start, end, { kind: "24x7" }), 8 * 3_600_000);
});

test("nights and weekends are waiting outside the business calendar", () => {
  const start = at("2026-01-02", "16:00", "America/New_York");
  const end = at("2026-01-05", "10:00", "America/New_York");
  assert.equal(elapsedMs(start, end, EASTERN), 2 * 3_600_000);
  assert.equal(elapsedMs(start, end, { kind: "24x7" }), 66 * 3_600_000);
});

test("a listed holiday removes that working day", () => {
  const start = at("2026-01-02", "16:00", "America/New_York");
  const end = at("2026-01-05", "10:00", "America/New_York");
  const withHoliday: BusinessCalendar = { ...EASTERN, holidays: ["2026-01-05"] };
  assert.equal(elapsedMs(start, end, withHoliday), 1 * 3_600_000);
});

test("spring-forward does not invent the missing local hour", () => {
  const calendar: BusinessCalendar = { ...EASTERN, workingDays: [7], startMinute: 60, endMinute: 4 * 60 };
  const start = at("2026-03-08", "01:00", "America/New_York");
  const end = at("2026-03-08", "04:00", "America/New_York");
  assert.equal(end - start, 2 * 3_600_000);
  assert.equal(elapsedMs(start, end, calendar), 2 * 3_600_000);
});

test("fall-back counts both occurrences of the repeated hour", () => {
  const calendar: BusinessCalendar = { ...EASTERN, workingDays: [7], startMinute: 60, endMinute: 2 * 60 };
  const start = at("2026-11-01", "01:00", "America/New_York");
  const end = at("2026-11-01", "02:00", "America/New_York");
  assert.equal(end - start, 2 * 3_600_000);
  assert.equal(elapsedMs(start, end, calendar), 2 * 3_600_000);
});

test("business lookback is shorter than the wall clock across a night", () => {
  const start = at("2026-01-08", "16:00", "America/New_York");
  const end = at("2026-01-09", "17:00", "America/New_York");
  assert.equal(elapsedMs(start, end, EASTERN), 9 * 3_600_000);
  assert.equal(elapsedMs(start, end, { kind: "24x7" }), 25 * 3_600_000);
});

test("an overnight shift is rejected", () => {
  assert.throws(
    () => elapsedMs(0, 1, { ...EASTERN, startMinute: 22 * 60, endMinute: 2 * 60 }),
    InvalidCalendarError,
  );
});
