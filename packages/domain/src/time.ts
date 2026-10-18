const TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/;

export function hasExplicitTimezone(value: string): boolean {
  return TIMESTAMP.test(value);
}

export function parseInstant(value: string): number | null {
  if (!hasExplicitTimezone(value)) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

export type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
  isoWeekday: number;
  ymd: string;
};

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  const cached = formatters.get(timeZone);
  if (cached) return cached;
  const created = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    fractionalSecondDigits: 3,
  });
  formatters.set(timeZone, created);
  return created;
}

export function zonedParts(utcMs: number, timeZone: string): ZonedParts {
  const map: Record<string, string> = {};
  for (const part of formatter(timeZone).formatToParts(new Date(utcMs))) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  let hour = Number(map.hour);
  if (hour === 24) hour = 0;
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const minute = Number(map.minute);
  const second = Number(map.second);
  const millisecond = Number(map.fractionalSecond ?? "0");
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const ymd = formatYmd(year, month, day);
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    millisecond,
    isoWeekday: weekday === 0 ? 7 : weekday,
    ymd,
  };
}

export function timeZoneOffsetMs(utcMs: number, timeZone: string): number {
  const zoned = zonedParts(utcMs, timeZone);
  const asUtc = Date.UTC(
    zoned.year,
    zoned.month - 1,
    zoned.day,
    zoned.hour,
    zoned.minute,
    zoned.second,
    zoned.millisecond,
  );
  return asUtc - utcMs;
}

export function formatYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function isoWeekday(year: number, month: number, day: number): number {
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

export function addCivilDays(
  year: number,
  month: number,
  day: number,
  days: number,
): { year: number; month: number; day: number } {
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

/**
 * Convert a civil time in `timeZone` to UTC.
 * A skipped civil time (spring forward) resolves to the first real instant after the gap.
 * A repeated civil time (fall back) resolves to the earlier instant.
 */
export function zonedCivilToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  millisecond: number,
  timeZone: string,
): number {
  const civilAsUtc = Date.UTC(year, month - 1, day, hour, minute, second, millisecond);
  const firstOffset = timeZoneOffsetMs(civilAsUtc, timeZone);
  let utc = civilAsUtc - firstOffset;
  const secondOffset = timeZoneOffsetMs(utc, timeZone);
  if (secondOffset !== firstOffset) utc = civilAsUtc - secondOffset;

  if (sameCivil(utc, year, month, day, hour, minute, second, timeZone)) return utc;

  const stepped = civilAsUtc - secondOffset;
  for (let delta = 0; delta <= 3 * 60 * 60 * 1000; delta += 60 * 1000) {
    const probe = stepped + delta;
    const parts = zonedParts(probe, timeZone);
    const probeCivil = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
      parts.millisecond,
    );
    if (probeCivil >= civilAsUtc) return probe;
  }
  return utc;
}

function sameCivil(
  utcMs: number,
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string,
): boolean {
  const parts = zonedParts(utcMs, timeZone);
  return (
    parts.year === year &&
    parts.month === month &&
    parts.day === day &&
    parts.hour === hour &&
    parts.minute === minute &&
    parts.second === second
  );
}
