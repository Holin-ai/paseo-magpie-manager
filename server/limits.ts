import type { Row } from "./runtime.ts";
const usage = new Map<string, { running: number; times: number[] }>();
// Reserve capacity synchronously and release it after the last streamed byte.
export function reserve(p: Row) {
  if (!p.maxConcurrency && !p.maxRPM) return () => {};
  const state = usage.get(p.id) ?? { running: 0, times: [] };
  const now = Date.now();
  state.times = state.times.filter((t) => t > now - 60000);
  if (
    (p.maxConcurrency > 0 && state.running >= p.maxConcurrency) ||
    (p.maxRPM > 0 && state.times.length >= p.maxRPM)
  )
    return null;
  state.running++;
  if (p.maxRPM > 0) state.times.push(now);
  usage.set(p.id, state);
  return () => {
    state.running--;
    if (!state.running && !state.times.length) usage.delete(p.id);
  };
}
