import { InvalidDateError } from "./errors.js";

/** True only for a real calendar date written as YYYY-MM-DD (so 2026-02-30 is false). */
export function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function assertValidDate(value: string, label: string): void {
  if (!isValidDate(value)) throw new InvalidDateError(value, label);
}
