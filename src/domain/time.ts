const DAY_KEY_FORMATTER_CACHE = new Map<string, Intl.DateTimeFormat>();

export function assertValidTimeZone(timeZone: string): void {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date());
  } catch (error) {
    throw new Error(`Invalid timezone: ${timeZone}`, { cause: error });
  }
}

export function getLocalDayKey(date: Date, timeZone: string): string {
  const formatter =
    DAY_KEY_FORMATTER_CACHE.get(timeZone) ??
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });

  DAY_KEY_FORMATTER_CACHE.set(timeZone, formatter);

  const parts = formatter.formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;

  if (!year || !month || !day) {
    throw new Error("Unable to format local day key");
  }

  return `${year}-${month}-${day}`;
}

export function minutesToMilliseconds(minutes: number): number {
  return minutes * 60_000;
}

export function isRecentEnough(
  timestamp: string,
  now: Date,
  cutoffMs: number,
): boolean {
  const value = Date.parse(timestamp);
  if (Number.isNaN(value)) {
    return false;
  }

  return now.getTime() - value <= cutoffMs;
}
