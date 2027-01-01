/**
 * True if someone is there to answer a question: both input and output are a
 * terminal. In a script or a pipe, commands show an error instead of asking.
 */
export function isInteractive(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}
