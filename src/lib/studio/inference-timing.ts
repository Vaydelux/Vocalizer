/** Measured inference-window timing. No estimates from initialization or percent alone. */
export interface WindowTiming {
  engine: string;
  total: number;
  completed: number;
  at: number;
  secondsPerWindow: number | null;
  intervals: number;
}

export function observeWindow(previous: WindowTiming | undefined, stage: string | null, now: number): WindowTiming | undefined {
  const match = /^(RoFormer|CUDA RoFormer|MDX) window (\d+)\/(\d+)$/.exec(stage ?? "");
  if (!match || !Number.isFinite(now)) return undefined;
  const completed = Number(match[2]), total = Number(match[3]);
  if (!Number.isSafeInteger(completed) || !Number.isSafeInteger(total) || completed < 1 || completed > total || total > 100000) return undefined;
  const initial: WindowTiming = { engine: match[1], total, completed, at: now, secondsPerWindow: null, intervals: 0 };
  if (!previous || previous.engine !== initial.engine || previous.total !== total || completed < previous.completed || now < previous.at) return initial;
  if (completed === previous.completed) return previous;
  const interval = (now - previous.at) / (1000 * (completed - previous.completed));
  if (!Number.isFinite(interval) || interval <= 0) return initial;
  return { ...initial, secondsPerWindow: previous.secondsPerWindow === null ? interval : previous.secondsPerWindow * 0.65 + interval * 0.35, intervals: previous.intervals + 1 };
}

export function estimateWindows(timing: WindowTiming | undefined, now: number): { remainingSeconds: number | null; stale: boolean } {
  if (!timing || timing.completed >= timing.total || timing.secondsPerWindow === null || timing.intervals < 2) return { remainingSeconds: null, stale: false };
  const since = Math.max(0, (now - timing.at) / 1000);
  if (since > Math.max(60, 3 * timing.secondsPerWindow)) return { remainingSeconds: null, stale: true };
  // Allow for an in-progress window, but never count an unfinished window as done.
  const estimate = (timing.total - timing.completed) * timing.secondsPerWindow - Math.min(since, timing.secondsPerWindow);
  return { remainingSeconds: Math.max(timing.secondsPerWindow * 0.25, estimate), stale: false };
}

export function formatRunDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), rem = s % 60;
  return h ? `${h}h ${m}m` : m ? `${m}m ${rem}s` : `${rem}s`;
}
