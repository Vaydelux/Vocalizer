#!/usr/bin/env python3
"""
Standalone separation verifier — the command-line path that does not depend on
Electron, React, or any dev server.

Drives the inference worker's protocol end-to-end:
  init → separate → (progress) → result → FFprobe validation of each stem.

Usage:
  python scripts/verify-separation.py --input song.wav --out ./sep-out \
      --model-path /absolute/path/to/UVR-MDX-NET-Inst_HQ_5.onnx
  # Frozen Windows worker:
  python scripts/verify-separation.py --input song.wav --out ./sep-out \
      --model-path C:/models/UVR-MDX-NET-Inst_HQ_5.onnx \
      --worker-exe release/win-unpacked/resources/inference/inference-worker.exe

Exits non-zero if any output fails verification. This script performs REAL
inference; it is not a mock and must not be treated as one.
"""

from __future__ import annotations
import argparse
import hashlib
import json
import os
import subprocess
import sys
import time
import queue
import threading
import signal

WORKER_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "inference", "worker")


def sha256_file(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def ffprobe(path: str) -> dict:
    argv = [os.environ.get("LAS_FFPROBE_PATH", "ffprobe"), "-v", "error", "-show_format", "-show_streams", "-print_format", "json", path]
    proc = subprocess.run(argv, capture_output=True, text=True, timeout=60)
    if proc.returncode != 0:
        raise RuntimeError(f"FFprobe failed for {path}: {proc.stderr[:200]}")
    return json.loads(proc.stdout)


def verify_stem(path: str, expected_duration: float) -> float:
    if not os.path.isfile(path):
        raise RuntimeError(f"Missing stem file: {path}")
    if os.path.getsize(path) == 0:
        raise RuntimeError(f"Empty stem file: {path}")
    info = ffprobe(path)
    streams = [s for s in info.get("streams", []) if s.get("codec_type") == "audio"]
    if not streams:
        raise RuntimeError(f"No audio stream in {path}")
    s = streams[0]
    dur = float(s.get("duration") or info.get("format", {}).get("duration") or 0)
    if dur <= 0:
        raise RuntimeError(f"Zero duration in {path}")
    if abs(dur - expected_duration) > 0.5:
        raise RuntimeError(f"Duration mismatch in {path}: {dur:.2f}s vs input {expected_duration:.2f}s")
    sr = int(s.get("sample_rate", 0))
    ch = int(s.get("channels", 0))
    if sr < 8000 or ch < 1:
        raise RuntimeError(f"Invalid sample rate/channels in {path}: {sr}/{ch}")
    return dur


def main() -> int:
    ap = argparse.ArgumentParser(description="Verify real two-stem separation end-to-end.")
    ap.add_argument("--input", required=True, help="Source audio file")
    ap.add_argument("--out", required=True, help="Output directory for stems")
    ap.add_argument("--model-path", required=True, help="Absolute path to existing compatible ONNX model, never downloaded")
    ap.add_argument("--worker-exe", help="Optional frozen Windows worker executable (otherwise use Python source worker)")
    ap.add_argument("--architecture", choices=["mdx-net", "bs-roformer", "melband-roformer"], default="mdx-net")
    ap.add_argument("--device", choices=["cpu", "cuda", "directml"], default="cpu")
    ap.add_argument("--config-path", help="RoFormer sibling config.yaml")
    ap.add_argument("--cuda-python", help="Trusted optional CUDA venv interpreter; explicit local hardware qualification")
    ap.add_argument("--directml-python", help="Trusted optional DirectML venv interpreter")
    ap.add_argument("--ffmpeg-path", default=os.environ.get("LAS_FFMPEG_PATH", "ffmpeg"))
    ap.add_argument("--ffprobe-path", default=os.environ.get("LAS_FFPROBE_PATH", "ffprobe"))
    ap.add_argument("--format", default="wav", choices=["wav", "wav24", "mp3", "flac"])
    ap.add_argument("--stems", default="Vocals,Instrumental")
    ap.add_argument("--segment", type=int, default=256, help="MDX segment size (lower = less RAM)")
    ap.add_argument("--timeout", type=int, default=300, help="Total worker protocol deadline in seconds")
    args = ap.parse_args()
    if not 30 <= args.timeout <= 1800:
        ap.error("--timeout must be 30–1800 seconds")

    if not os.path.isfile(args.model_path):
        print("Model checkpoint not found; automatic downloads are disabled.", file=sys.stderr)
        return 2
    model_path = os.path.abspath(args.model_path)
    if args.architecture == "mdx-net":
        if os.path.basename(model_path) != "UVR-MDX-NET-Inst_HQ_5.onnx" or args.device not in ("cpu", "directml") or args.config_path:
            ap.error("MDX requires the approved HQ 5 checkpoint and CPU or DirectML, without YAML.")
    else:
        config = os.path.abspath(args.config_path or os.path.join(os.path.dirname(model_path), "config.yaml"))
        if os.path.basename(model_path) != "model.safetensors" or not os.path.isfile(config) or os.path.basename(config) != "config.yaml" or os.path.dirname(config) != os.path.dirname(model_path):
            ap.error("RoFormer requires model.safetensors with sibling config.yaml.")
    if args.device == "directml" and (args.architecture != "mdx-net" or not args.worker_exe or not args.directml_python or not os.path.isfile(args.directml_python)):
        ap.error("DirectML qualification requires MDX, the frozen parent and trusted DirectML venv interpreter.")
    if args.device == "cuda" and (not args.worker_exe or not args.cuda_python or not os.path.isfile(args.cuda_python)):
        ap.error("CUDA qualification requires the actual frozen parent and trusted CUDA venv interpreter.")
    os.environ["LAS_FFPROBE_PATH"] = args.ffprobe_path
    os.environ["LAS_FFMPEG_PATH"] = args.ffmpeg_path
    src_info = ffprobe(args.input)
    src_streams = [s for s in src_info.get("streams", []) if s.get("codec_type") == "audio"]
    if not src_streams:
        print("Input has no audio stream", file=sys.stderr)
        return 2
    expected_duration = float(src_info.get("format", {}).get("duration") or 0)
    print(f"Input: {args.input} — {expected_duration:.2f}s")

    stems = [s.strip() for s in args.stems.split(",") if s.strip()]
    os.makedirs(args.out, exist_ok=True)
    worker = os.path.abspath(os.path.join(WORKER_DIR, "main.py"))

    separate_req = {
        "type": "separate",
        "requestId": "verify-1",
        "modelId": os.path.basename(model_path),
        "modelPath": model_path,
        "architecture": args.architecture,
        "inputPath": os.path.abspath(args.input),
        "outputDir": os.path.abspath(args.out),
        "requestedStems": stems,
        "outputFormat": args.format,
        "device": args.device,
    }
    if args.architecture == "mdx-net":
        separate_req["segmentSize"] = args.segment
    else:
        separate_req["configPath"] = config
    env = os.environ.copy()
    for key in ("LAS_CUDA_PYTHON", "LAS_CUDA_WORKER_SCRIPT", "LAS_DML_PYTHON", "LAS_DML_WORKER_SCRIPT"):
        env.pop(key, None)
    if args.device == "cuda":
        env["LAS_CUDA_PYTHON"] = os.path.abspath(args.cuda_python)
        env["LAS_CUDA_WORKER_SCRIPT"] = worker
    elif args.device == "directml":
        env["LAS_DML_PYTHON"] = os.path.abspath(args.directml_python)
        env["LAS_DML_WORKER_SCRIPT"] = worker

    t0 = time.time()
    command = [os.path.abspath(args.worker_exe)] if args.worker_exe else [sys.executable, worker]
    proc = subprocess.Popen(
        command,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=None,
        text=True,
        cwd=WORKER_DIR,
        env=env,
        start_new_session=os.name != "nt",
    )
    assert proc.stdin is not None and proc.stdout is not None

    def send(msg: dict) -> None:
        proc.stdin.write(json.dumps(msg) + "\n")
        proc.stdin.flush()

    # A blocking readline has no deadline on Windows. A dedicated reader
    # feeds a bounded queue while the main thread enforces startup/job limits.
    messages = queue.Queue(maxsize=256)
    def reader():
        for line in proc.stdout:
            messages.put(line)
        messages.put(None)
    threading.Thread(target=reader, daemon=True).start()
    deadline = time.monotonic() + args.timeout
    def receive(until):
        while True:
            left = until - time.monotonic()
            if left <= 0:
                raise TimeoutError("Worker protocol deadline expired")
            try:
                line = messages.get(timeout=left)
            except queue.Empty as exc:
                raise TimeoutError("Worker protocol deadline expired") from exc
            if line is None:
                raise RuntimeError("Worker stdout closed before terminal response")
            try:
                msg = json.loads(line)
                if isinstance(msg, dict):
                    return msg
            except json.JSONDecodeError:
                raise RuntimeError("Non-protocol stdout from inference worker")

    def terminate_tree():
        if proc.poll() is not None:
            return
        if os.name == "nt":
            subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                           capture_output=True, timeout=15, check=False)
        else:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()

    result = None
    error = None
    try:
        print("Starting worker protocol handshake", flush=True)
        send({"type": "init", "protocolVersion": 1})
        startup_deadline = min(deadline, time.monotonic() + (120 if args.device != "cpu" else 60))
        while True:
            msg = receive(startup_deadline)
            if msg.get("type") == "ready":
                if msg.get("protocolVersion") != 1 or args.device not in msg.get("devices", []):
                    raise RuntimeError(f"Requested device not confirmed by worker: {args.device}")
                break
            if msg.get("type") == "error":
                raise RuntimeError(f"Worker initialization error: {msg}")
        print(f"Worker ready; submitting {args.architecture} on {args.device}", flush=True)
        send(separate_req)
        while True:
            msg = receive(deadline)
            if msg.get("type") == "progress":
                p = msg.get("progress")
                print(f"  [{msg.get('stage')}] {'indeterminate' if p is None else f'{p:.0%}'}", flush=True)
            elif msg.get("type") == "result":
                result = msg
                break
            elif msg.get("type") == "error":
                error = msg
                break
        send({"type": "shutdown"})
        proc.wait(timeout=15)
    except (TimeoutError, RuntimeError, OSError, subprocess.TimeoutExpired) as exc:
        print(f"SEPARATION FAILED: {exc}", file=sys.stderr, flush=True)
        return 1
    finally:
        terminate_tree()

    if error or not result:
        print(f"SEPARATION FAILED: {error or 'no result'}", file=sys.stderr)
        return 1

    if result.get("deviceUsed") != args.device or result.get("fallbackUsed") is not False:
        print("SEPARATION FAILED: requested device did not execute without fallback.", file=sys.stderr)
        return 1
    elapsed = time.time() - t0
    print(f"Separation completed in {elapsed:.1f}s on {result['deviceUsed']} — verifying outputs:")
    ok = True
    for stem in result["stems"]:
        try:
            dur = verify_stem(stem["path"], expected_duration)
            print(f"  OK  {stem['stem']:<14} {stem['path']}  ({dur:.2f}s)")
        except RuntimeError as e:
            print(f"  FAIL {stem['stem']:<14} {e}")
            ok = False

    # Distinct filenames alone are insufficient: assert the expected labels
    # and different binary output. This is a pipeline integrity check, not an SDR
    # or SI-SDR score of separation quality.
    actual_stems = [item["stem"] for item in result["stems"]]
    distinct_files = len({os.path.realpath(item["path"]) for item in result["stems"]}) == len(stems)
    unique_labels = len(set(actual_stems)) == len(stems) and set(actual_stems) == set(stems)
    nonidentical_audio = len({
        sha256_file(item["path"])
        for item in result["stems"] if os.path.isfile(item["path"])
    }) == len(stems) if ok else False
    passed = ok and unique_labels and distinct_files and nonidentical_audio
    if not passed:
        print("Output integrity failed: stems must be uniquely labeled, verified and non-identical.", file=sys.stderr)
    print("RESULT:", "PASS" if passed else "FAIL")
    return 0 if passed else 1


if __name__ == "__main__":
    sys.exit(main())
