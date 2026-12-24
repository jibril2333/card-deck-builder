/**
 * How a refresh ended, and why a script in it failed.
 *
 * The daemon works these out; the settings page and the notification show
 * them. A failed script does not stop the ones after it, so a run ends in one
 * of three ways rather than two.
 */

export type RefreshOutcome = "ok" | "partial" | "failed";

export type RefreshFailure = {
  stage: string;
  /** As `refresh-stages` names it, with the extension. */
  script: string;
  reason: string;
};

/** Long enough for an HTTP status with its address, short enough for a push. */
const MAX_REASON = 160;

/** `[sync] ERROR: TypeError: fetch failed` → `fetch failed`. */
function bareMessage(line: string): string {
  let s = line
    .trim()
    .replace(/\s*\{$/, "")
    .replace(/^\[[\w-]+\]\s+/, "");
  for (;;) {
    const m = /^(?:ERROR|DOMException|\w*Error)(?: \[(\w+)\])?:(?:\s+(.*))?$/.exec(s);
    if (!m) return s;
    // `AggregateError [ETIMEDOUT]:` carries no message, only the code.
    if (!m[2]) return m[1] ?? s;
    s = m[2];
  }
}

/**
 * The line of a failed script's stderr that says what went wrong; "" when it
 * said nothing.
 *
 * That is the last line that starts at the margin: Node indents the stack and
 * the properties below an error, and a script that refuses to write says so
 * last. For a failed request the useful half is the cause ("fetch failed" is
 * all the error itself says), so the two are joined.
 */
export function failureReason(stderr: string): string {
  const lines = stderr.split(/\r?\n/);
  const at = lines.findLastIndex(
    (l) => /^[^\s}]/.test(l) && !/^(?:\[retry\]|Node\.js v)/.test(l),
  );
  if (at < 0) return "";
  const cause = lines
    .slice(at + 1)
    .map((l) => /^\s+\[cause\]: (.*)$/.exec(l)?.[1])
    .find((c) => c !== undefined);
  const message = bareMessage(lines[at]);
  const reason = cause ? `${message}: ${bareMessage(cause)}` : message;
  return reason.length > MAX_REASON ? `${reason.slice(0, MAX_REASON)}…` : reason;
}
