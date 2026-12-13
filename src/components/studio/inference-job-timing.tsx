"use client";

import { useEffect, useState } from "react";
import { estimateWindows, formatRunDuration } from "@/lib/studio/inference-timing";
import type { Job } from "@/lib/studio/types";

/** Mounted only for active jobs; never uses fake progress or a frozen clock. */
export function InferenceJobTiming({ job }: { job: Job }) {
  const [clock, setClock] = useState(() => ({ wall: Date.now(), mono: performance.now() }));
  useEffect(() => {
    const timer = window.setInterval(() => setClock({ wall: Date.now(), mono: performance.now() }), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const timing = job.windowTiming;
  const elapsed = job.startedAt === null ? null : formatRunDuration((clock.wall - job.startedAt) / 1000);
  const estimate = estimateWindows(timing, clock.mono);
  const eta = estimate.remainingSeconds === null ? null : formatRunDuration(estimate.remainingSeconds);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-nums text-muted-foreground">
      {elapsed && <span>Elapsed {elapsed}</span>}
      {timing && <span>Windows {timing.completed}/{timing.total}</span>}
      {job.state === "running" && timing && (eta ? <span>~{eta} inference left · encoding extra</span> :
        <span>{estimate.stale ? "Awaiting next window · estimate unavailable" : timing.completed === timing.total ? "Windows finished · finalizing" : "Measuring window speed…"}</span>)}
      {job.state === "running" && !timing && job.progress === null && <span>Waiting for measurable progress</span>}
    </div>
  );
}
