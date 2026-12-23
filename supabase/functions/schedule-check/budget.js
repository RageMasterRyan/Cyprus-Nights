// Time limits for the daily check (kept free of Deno APIs so they can be tested with Node).
//
// The free plan stops a function 150 seconds after it starts, finished or not. On 22 Dec 2026 info.cy was slow
// (13 seconds a page) and the check was cut off before the duplicate check, the admins' message and the report.
// So every website gets its own time limit, reading stops READ_MS after the start, and the rest of the time is
// kept for the steps that must always run.
export const READ_MS = 100000, SITE_MS = 25000, PAGE_MS = 15000;
export const SLOW = "too slow to answer today", GUARDED = "showed a robot check instead of its page";

// A clock for one run. until(ms): the moment a website must be done by (its own share, never past the reading limit).
export function runClock(readMs = READ_MS, now = Date.now) {
  const end = now() + readMs;
  return { end, out: () => now() >= end, until: (ms) => Math.min(end, now() + ms) };
}
// A page reader that gives up at that moment. A site that's too slow says so in plain words in the report.
export function reader(fetcher, until, now = Date.now) {
  return async (url, headers) => {
    const left = Math.min(PAGE_MS, until - now());
    if (left < 250) throw new Error(SLOW);
    let r;
    try {
      r = await fetcher(url, { headers, signal: AbortSignal.timeout(left) });
      if (!r.ok) { try { await r.body?.cancel(); } catch { /* nothing to close */ } throw new Error(`${url} answered ${r.status}`); }
      const text = await r.text();
      // "One moment, please..." and the like: without this, a guarded page looks like a page with no events on it.
      if (/<title>\s*(?:one moment|just a moment|attention required|checking your browser)/i.test(text.slice(0, 5000))) throw new Error(GUARDED);
      return text;
    } catch (e) {
      if (e && (e.name === "TimeoutError" || e.name === "AbortError")) throw new Error(SLOW);
      throw e;
    }
  };
}
// Works through a list a few at a time. stop() is asked before each new item, so nothing starts after the time is up.
export async function pool(items, n, fn, stop = () => false) {
  const q = [...items];
  await Promise.all(Array.from({ length: n }, async () => { while (q.length && !stop()) await fn(q.shift()); }));
  return q.length; // how many were never started
}
