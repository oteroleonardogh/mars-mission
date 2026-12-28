/** The message of anything that can be thrown: in JavaScript that is not always an Error. */
export function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
