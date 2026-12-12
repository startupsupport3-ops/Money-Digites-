/**
 * Standardized Asia/Kolkata (IST, UTC+05:30) Date & Time Utilities
 * Used identically by both client and server to prevent midnight UTC drift,
 * day rollover glitches, and accidental month-change resets.
 */

export const IST_TIMEZONE = 'Asia/Kolkata';

const istDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: IST_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const istDateTimePartsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: IST_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const istDisplayFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIMEZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

const istShortMonthFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIMEZONE,
  month: 'short',
  year: 'numeric',
});

const istLongMonthFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIMEZONE,
  month: 'long',
  year: 'numeric',
});

/**
 * Returns current or given Date formatted as YYYY-MM-DD in Asia/Kolkata.
 */
export function getISTDateString(date: Date = new Date()): string {
  const parts = istDateFormatter.formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value || '2026';
  const month = parts.find((p) => p.type === 'month')?.value || '01';
  const day = parts.find((p) => p.type === 'day')?.value || '01';
  return `${year}-${month}-${day}`;
}

/**
 * Returns current or given Date formatted as YYYY-MM in Asia/Kolkata.
 */
export function getISTYearMonth(date: Date = new Date()): string {
  return getISTDateString(date).slice(0, 7);
}

/**
 * Returns an ISO-8601 timestamp string anchored to +05:30 (Asia/Kolkata),
 * e.g. '2026-11-13T08:15:30+05:30'. Preserves chronological sorting via Date.parse().
 */
export function getISTTimestamp(date: Date = new Date()): string {
  const parts = istDateTimePartsFormatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }
  const hour = map.hour === '24' ? '00' : map.hour || '00';
  return `${map.year}-${map.month}-${map.day}T${hour}:${map.minute || '00'}:${map.second || '00'}+05:30`;
}

/**
 * Returns current or given Date formatted as HH:mm in Asia/Kolkata.
 */
export function getISTTimeString(date: Date = new Date()): string {
  const parts = istDateTimePartsFormatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }
  const hour = map.hour === '24' ? '00' : map.hour || '00';
  return `${hour}:${map.minute || '00'}`;
}

/**
 * Format YYYY-MM safely in Asia/Kolkata (using midday UTC on the 15th to avoid any DST/TZ boundary).
 */
export function formatISTMonthLabel(ym: string, style: 'short' | 'long' = 'short'): string {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym || 'All Months';
  const [yStr, mStr] = ym.split('-');
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return ym;
  const safeMidMonth = new Date(Date.UTC(y, m - 1, 15, 12, 0, 0));
  return style === 'long'
    ? istLongMonthFormatter.format(safeMidMonth)
    : istShortMonthFormatter.format(safeMidMonth);
}

/**
 * Format YYYY-MM-DD safely in Asia/Kolkata, e.g. '14 Nov 2026'.
 */
export function formatISTDateLabel(dateStr: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '';
  const [yStr, mStr, dStr] = dateStr.split('-');
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  const d = parseInt(dStr, 10);
  const safeMidDay = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(safeMidDay);
}

/**
 * Shift YYYY-MM by +offset or -offset months deterministically.
 */
export function shiftYearMonth(ym: string, offset: number): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return getISTYearMonth();
  const [yearStr, monthStr] = ym.split('-');
  let year = parseInt(yearStr, 10);
  let month = parseInt(monthStr, 10) + offset;
  while (month > 12) {
    month -= 12;
    year += 1;
  }
  while (month < 1) {
    month += 12;
    year -= 1;
  }
  return `${year}-${month.toString().padStart(2, '0')}`;
}

/**
 * Format an ISO timestamp in readable Asia/Kolkata time.
 */
export function formatISTDateTimeDisplay(isoOrDate: string): string {
  if (!isoOrDate) return '';
  const parsed = new Date(isoOrDate);
  if (Number.isNaN(parsed.getTime())) return isoOrDate;
  return `${istDisplayFormatter.format(parsed)} IST`;
}

/**
 * Compare two timestamps safely; returns true if candidate is newer or equal to existing.
 */
export function isTimestampNewerOrEqual(
  candidateTimestamp?: string | null,
  existingTimestamp?: string | null
): boolean {
  if (!existingTimestamp) return true;
  if (!candidateTimestamp) return false;
  const candidateMs = Date.parse(candidateTimestamp);
  const existingMs = Date.parse(existingTimestamp);
  if (Number.isNaN(existingMs)) return true;
  if (Number.isNaN(candidateMs)) return false;
  return candidateMs >= existingMs;
}

/**
 * Returns the number of calendar days in a given 1-indexed month (e.g. (2026, 11) -> 30).
 */
export function getMonthDaysCount(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export interface ISTDigitalClockParts {
  hours: string;
  minutes: string;
  seconds: string;
  period: string;
  timeFormatted: string;
  dateLabel: string;
  isoDate: string;
}

const istClockTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

const istClockDateFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIMEZONE,
  weekday: 'short',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

/**
 * Returns deterministic Asia/Kolkata (IST) Hours, Minutes, Seconds, AM/PM and Today's Date
 * for the Header Digital Clock component.
 */
export function formatISTDigitalClockParts(date: Date = new Date()): ISTDigitalClockParts {
  const parts = istClockTimeFormatter.formatToParts(date);
  const hours = (parts.find((p) => p.type === 'hour')?.value || '12').padStart(2, '0');
  const minutes = (parts.find((p) => p.type === 'minute')?.value || '00').padStart(2, '0');
  const seconds = (parts.find((p) => p.type === 'second')?.value || '00').padStart(2, '0');
  const periodRaw = parts.find((p) => p.type === 'dayPeriod')?.value || 'AM';
  const period = periodRaw.toUpperCase();
  return {
    hours,
    minutes,
    seconds,
    period,
    timeFormatted: `${hours}:${minutes}:${seconds}`,
    dateLabel: istClockDateFormatter.format(date),
    isoDate: getISTDateString(date),
  };
}
