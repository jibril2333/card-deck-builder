/**
 * fetch, tried again when the failure is the network's rather than the
 * request's.
 *
 * Two nightly refreshes died on the first page of the Chinese card API — a 504
 * from its gateway on 2026-12-17, a TCP read timeout on 2026-12-08 — and every
 * stage after it (art, keywords, rulings, prices, ban list) waited a day. Both
 * were gone by the next night; a minute later would have done.
 *
 * Retried: no response at all (DNS, reset, timeout) and 5xx / 429.
 * Not retried: every other status. A 4xx is an answer — the 422 digimoncard.io
 * began returning on 2026-09-11 was the API changing, and asking three times
 * would only have taken longer to say so.
 *
 * Only for the requests a whole stage stands on: one page of a paged feed, one
 * catalogue download. The per-set scrapers already catch a failed set and move
 * on, and retrying inside a loop of four thousand requests would turn a site
 * that is actually down into an hour of waiting.
 */

/** Pauses before the second and third attempt. */
const DELAYS_MS = [10_000, 60_000];
/** Per attempt, up to the response headers; undici's own default is 5 min. */
const TIMEOUT_MS = 120_000;

type Options = {
  delaysMs?: number[];
  timeoutMs?: number;
};

function transientStatus(status: number): boolean {
  return status >= 500 || status === 429;
}

function describe(e: unknown): string {
  const err = e as { message?: string; cause?: { code?: string } };
  return err?.cause?.code ?? err?.message ?? String(e);
}

export async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  { delaysMs = DELAYS_MS, timeoutMs = TIMEOUT_MS }: Options = {},
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const last = attempt >= delaysMs.length;
    let why: string;
    try {
      const res = await fetch(url, {
        ...init,
        signal: init.signal ?? AbortSignal.timeout(timeoutMs),
      });
      if (last || !transientStatus(res.status)) return res;
      why = `HTTP ${res.status}`;
      // Unread, a body holds its connection open until it is collected.
      await res.body?.cancel().catch(() => {});
    } catch (e) {
      if (last) throw e;
      why = describe(e);
    }
    const wait = delaysMs[attempt];
    console.error(`[retry] ${url} — ${why}; trying again in ${Math.round(wait / 1000)}s`);
    await new Promise((r) => setTimeout(r, wait));
  }
}
