/**
 * FFmpeg process runner — safe, cancellable, with real progress and output
 * verification.
 *
 * Security: spawns with `shell: false` using the argv produced by
 * `buildFfmpegCommand`. No user string is interpolated into a shell.
 *
 * Cancellation: each job's child process is tracked by jobId; `cancel(jobId)`
 * sends SIGKILL (and SIGTERM first on non-Windows) and removes the temp output.
 *
 * Progress: parses FFmpeg's `-progress pipe:1` machine-readable output to
 * produce a real 0..1 fraction. When duration is unknown it reports null
 * (indeterminate) — never a fabricated percentage.
 *
 * Verification: after FFmpeg exits 0, the output is re-probed with FFprobe to
 * confirm a non-zero duration and non-zero size before reporting success.
 */

import { spawn, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import { buildFfmpegCommand } from "./ffmpeg-args";
import { localMediaInputArgs } from "./local-media-protocol";
import { getFfmpegPath } from "./paths";
import { createStagedOutput, publishStagedOutput, cleanupStagedOutput } from "./export-file";
import { probeFile } from "./ffprobe";
import { assertOutputExtension } from "./ffmpeg-output-preflight";
import { MainError, studioError, toMainErrorPayload, type MainErrorCode } from "./errors";
import type { FfmpegOp, FfmpegResult, FfmpegProgress } from "../../shared/ipc";

interface RunHandle {
  /** Null while FFprobe is verifying the source, before FFmpeg is spawned. */
  proc: ChildProcess | null;
  outputPath: string | null;
  aborted: boolean;
  controller: AbortController;
}

const activeJobs = new Map<string, RunHandle>();

/** Progress callback receives {progress, stage}. */
export type ProgressEmitter = (p: FfmpegProgress) => void;

export async function runFfmpeg(op: FfmpegOp, emit: ProgressEmitter): Promise<FfmpegResult> {
  const ffmpeg = getFfmpegPath();
  if (!ffmpeg) {
    throw studioError("CAPABILITY_UNAVAILABLE", "FFmpeg binary is not bundled. Bundle it via electron-builder extraResources.");
  }
  if (activeJobs.has(op.jobId)) {
    throw studioError("INPUT_INVALID", "A native audio operation already uses this job ID.");
  }
  // Register before any async metadata probe. Cancellation during preflight
  // must prevent a late FFmpeg spawn and must not create a partial export.
  const handle: RunHandle = {
    proc: null,
    outputPath: null,
    aborted: false,
    controller: new AbortController(),
  };
  activeJobs.set(op.jobId, handle);

  let stagedPath: string;
  let expectedCopyCodec: string | undefined;
  let built: ReturnType<typeof buildFfmpegCommand>;
  try {
    if (op.kind === "trim" && op.lossless) {
      const source = await probeFile(op.inputPath, handle.controller.signal);
      expectedCopyCodec = source.codec ?? undefined;
      assertOutputExtension(op, source);
    } else {
      assertOutputExtension(op);
    }
    if (handle.aborted) throw studioError("CANCELLED", "Export cancelled before FFmpeg started.");
    // Never feed FFmpeg the destination path. A failed output must never
    // truncate or replace an existing user's file.
    stagedPath = createStagedOutput(op.outputPath);
    handle.outputPath = stagedPath;
    built = buildFfmpegCommand({ ...op, outputPath: stagedPath });
    if (handle.aborted) throw studioError("CANCELLED", "Export cancelled before FFmpeg started.");
  } catch (error) {
    activeJobs.delete(op.jobId);
    if (handle.outputPath) cleanupStagedOutput(handle.outputPath);
    if (handle.aborted) throw studioError("CANCELLED", "Export cancelled before FFmpeg started.");
    if (error instanceof Error && !(error instanceof MainError)) {
      throw studioError("INPUT_INVALID", error.message);
    }
    throw error;
  }
  const argv = localMediaInputArgs(built.argv);

  return new Promise<FfmpegResult>((resolve, reject) => {
    const proc = spawn(ffmpeg, argv, { shell: false, windowsHide: true });
    handle.proc = proc;

    let stderr = "";
    let totalDuration: number | null = null;

    // Probe the source duration once (best-effort) to convert FFmpeg's
    // out_time_ms into a 0..1 fraction. For multi-input ops (join/mix), this
    // remains null and progress is indeterminate.
    void maybeProbeSourceDuration(op).then((d) => {
      totalDuration = d;
    });

    proc.stderr.on("data", (chunk: Buffer) => {
      // Avoid unbounded RAM use from large FFmpeg error logs.
      stderr = (stderr + chunk.toString()).slice(-4096);
    });
    proc.stdout.on("data", (chunk: Buffer) => {
      const text = chunk.toString();
      for (const line of text.split("\n")) {
        if (line.startsWith("out_time_us=") && totalDuration) {
          const us = parseInt(line.slice("out_time_us=".length), 10);
          const frac = Math.min(1, Math.max(0, us / 1_000_000 / totalDuration));
          emit({ jobId: op.jobId, progress: frac, stage: "Processing" });
        }
      }
    });

    proc.on("error", (err) => {
      activeJobs.delete(op.jobId);
      cleanupStagedOutput(stagedPath);
      reject(studioError("ENCODE_FAILED", `FFmpeg spawn failed: ${err.message}`));
    });

    proc.on("close", (code) => {
      // Keep the handle registered through FFprobe validation and publication.
      // Otherwise a user can cancel after FFmpeg exits but before the output
      // becomes visible, and the cancellation is incorrectly reported lost.
      if (handle.aborted) {
        activeJobs.delete(op.jobId);
        cleanupStagedOutput(stagedPath);
        reject(studioError("CANCELLED"));
        return;
      }
      if (code !== 0) {
        activeJobs.delete(op.jobId);
        cleanupStagedOutput(stagedPath);
        const detail = stderr.slice(-400);
        reject(studioError("ENCODE_FAILED", `FFmpeg exited ${code}. ${detail}`));
        return;
      }
      // Verify the output: exists, non-zero size, decodable.
      verifyOutput(stagedPath, expectedCopyCodec)
        .then((verified) => {
          if (handle.aborted) {
            activeJobs.delete(op.jobId);
            cleanupStagedOutput(stagedPath);
            reject(studioError("CANCELLED"));
            return;
          }
          if (!verified.verified) {
            activeJobs.delete(op.jobId);
            cleanupStagedOutput(stagedPath);
            reject(studioError("OUTPUT_EMPTY", "The encoded output failed audio verification."));
            return;
          }
          try {
            publishStagedOutput(stagedPath, op.outputPath);
          } catch (error) {
            activeJobs.delete(op.jobId);
            cleanupStagedOutput(stagedPath);
            reject(studioError("PERMISSION_DENIED",
              `Could not publish the verified audio file without overwriting another file: ${String(error)}`));
            return;
          }
          activeJobs.delete(op.jobId);
          emit({ jobId: op.jobId, progress: 1, stage: "Completed" });
          resolve({
            outputPath: op.outputPath,
            sizeBytes: verified.sizeBytes,
            durationSec: verified.durationSec,
            verified: true,
          });
        })
        .catch((err) => {
          activeJobs.delete(op.jobId);
          cleanupStagedOutput(stagedPath);
          reject(handle.aborted ? studioError("CANCELLED") : err);
        });
    });
  });
}

/** Cancel a running job: kill the process and mark aborted. */
export function cancelJob(jobId: string): boolean {
  const handle = activeJobs.get(jobId);
  if (!handle) return false;
  handle.aborted = true;
  handle.controller.abort();
  const proc = handle.proc;
  // A source probe may still be running. Cancelling before FFmpeg starts
  // must be effective too, without attempting to kill a nonexistent child.
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) {
    return true;
  }
  try {
    if (process.platform === "win32") {
      if (proc.pid) {
        const killer = spawn("taskkill", ["/PID", String(proc.pid), "/T", "/F"], {
          shell: false, windowsHide: true, stdio: "ignore",
        });
        killer.once("error", () => {
          try { proc.kill(); } catch { /* already exited */ }
        });
      } else {
        try { proc.kill(); } catch { /* already exited */ }
      }
    } else {
      proc.kill("SIGTERM");
      setTimeout(() => {
        try { proc.kill("SIGKILL"); } catch { /* already dead */ }
      }, 500);
    }
  } catch {
    /* already exited */
  }
  return true;
}

async function maybeProbeSourceDuration(op: FfmpegOp): Promise<number | null> {
  try {
    const inputPath =
      op.kind === "trim" || op.kind === "pitch" || op.kind === "convert"
        ? op.inputPath
        : op.kind === "mix"
          ? op.instrumentalPath
          : null; // join has multiple inputs; skip
    if (!inputPath) return null;
    const meta = await probeFile(inputPath);
    return meta.duration > 0 ? meta.duration : null;
  } catch {
    return null;
  }
}

async function verifyOutput(
  outputPath: string,
  expectedCopyCodec?: string,
): Promise<{ verified: boolean; sizeBytes: number; durationSec: number }> {
  let sizeBytes = 0;
  try {
    sizeBytes = fs.statSync(outputPath).size;
  } catch {
    return { verified: false, sizeBytes: 0, durationSec: 0 };
  }
  if (sizeBytes === 0) return { verified: false, sizeBytes: 0, durationSec: 0 };
  try {
    const meta = await probeFile(outputPath);
    // A stream-copy must retain the input audio codec exactly. An unexpected
    // decoder/muxer result is not published even if it has nonzero duration.
    return {
      verified: meta.duration > 0 && (!expectedCopyCodec || meta.codec === expectedCopyCodec),
      sizeBytes,
      durationSec: meta.duration,
    };
  } catch {
    return { verified: false, sizeBytes, durationSec: 0 };
  }
}

/** Re-export the payload serializer for IPC handlers. */
export { toMainErrorPayload, type MainErrorCode };
