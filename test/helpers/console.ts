import { vi } from "vitest";

/** Collects everything printed to the console. Undo it with vi.restoreAllMocks(). */
export function captureOutput(): { text: () => string; clear: () => void } {
  const lines: string[] = [];
  for (const method of ["log", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => void lines.push(args.join(" ")));
  }
  return { text: () => lines.join("\n"), clear: () => void (lines.length = 0) };
}
