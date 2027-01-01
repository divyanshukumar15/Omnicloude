/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Date fixtures for the publishing gate.
 *
 * The gate refuses to publish an advertisement whose `application_last_date`
 * has already passed (see `checkCriticalFieldsAndEvidence` in
 * `src/backend/publishing-gate/gate-rules.ts`, freshness rule). Hard-coded
 * fixture dates therefore rot: a suite that was green when the fixtures were
 * written turns red on its own once the wall clock passes them.
 *
 * Use these helpers so fixtures are always relative to "today" and the suite
 * never expires again. Offsets are in whole days; a positive offset is in the
 * future.
 */

const DAY_MS = 86_400_000;

/** Fixture calendar day at UTC midnight, `offsetDays` from today. */
function fixtureDay(offsetDays: number, now: Date = new Date()): Date {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  return new Date(today.getTime() + offsetDays * DAY_MS);
}

/** `YYYY-MM-DD` N days from today (default offsets below keep fixtures publishable). */
export function isoDay(offsetDays: number, now: Date = new Date()): string {
  return fixtureDay(offsetDays, now).toISOString().slice(0, 10);
}

/** `DD/MM/YYYY` N days from today, for PDF/notice body text and evidence snippets. */
export function dmyDay(offsetDays: number, now: Date = new Date()): string {
  const [year, month, day] = isoDay(offsetDays, now).split('-');
  return `${day}/${month}/${year}`;
}

/** Calendar year N years from today, for stale-year title fixtures. */
export function yearOffset(years: number, now: Date = new Date()): number {
  return now.getUTCFullYear() + years;
}

/** A valid application window that is always in the future: start +10d, last +40d. */
export const VALID_START_OFFSET_DAYS = 10;
export const VALID_LAST_OFFSET_DAYS = 40;

/** An application window that is always in the past, for expiry-blocking tests. */
export const EXPIRED_START_OFFSET_DAYS = -40;
export const EXPIRED_LAST_OFFSET_DAYS = -10;
