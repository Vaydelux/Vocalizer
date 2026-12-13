"""Opt-in CUDA runtime, from trusted launch environment only."""
from __future__ import annotations
import os
import sys
import subprocess
import json
from pathlib import Path
from contextlib import contextmanager
from errors import WorkerError

def cuda_available(torch):
    try:
        if not torch.cuda.is_available() or torch.cuda.get_device_capability(0)[0] < 7:
            return False
        with torch.inference_mode():
            x = torch.ones(128, device="cuda:0", dtype=torch.float32)
            y = torch.fft.rfft(x)
            return bool(torch.isfinite(y).all().item()) and float(y[0].real.item()) == 128.0
    except (RuntimeError, OSError, AssertionError, AttributeError):
        return False

def choose_device(request, available):
    if request == "cpu": return "cpu", False
    if request == "auto": return ("cuda", False) if available else ("cpu", True)
    if request == "cuda" and available: return "cuda", False
    raise WorkerError("device-unsupported", "CUDA unavailable; choose CPU or install the optional supported runtime.")

def optional_command(python_key="LAS_CUDA_PYTHON", script_key="LAS_CUDA_WORKER_SCRIPT"):
    python, script = os.environ.get(python_key, ""), os.environ.get(script_key, "")
    if not python or not script: return None
    exe, entry = Path(python), Path(script)
    if not exe.is_absolute() or not entry.is_absolute() or not exe.is_file() or not entry.is_file() or entry.name != "main.py":
        return None
    return [str(exe), "-I", str(entry)]

@contextmanager
def external_launch():
    env = dict(os.environ)
    base = getattr(sys, "_MEIPASS", None)
    if base:
        env["PATH"] = os.pathsep.join(item for item in env.get("PATH", "").split(os.pathsep)
            if item and not os.path.normcase(os.path.abspath(item)).startswith(os.path.normcase(os.path.abspath(base))))
    for key in list(env):
        if key.startswith("_PYI_") or key in ("PYTHONHOME", "PYTHONPATH"):
            env.pop(key, None)
    if os.name == "nt" and getattr(sys, "frozen", False):
        import ctypes
        kernel = ctypes.windll.kernel32
        if not kernel.SetDllDirectoryW(None):
            raise OSError("Cannot isolate optional CUDA interpreter DLL lookup")
        try: yield env
        finally: kernel.SetDllDirectoryW(str(base))
    else:
        yield env

def probe_command(command, flag, key):
    if not command: return False
    try:
        with external_launch() as env:
            result = subprocess.run(command + [flag], stdin=subprocess.DEVNULL,
                capture_output=True, text=True, timeout=35, env=env, shell=False)
        return result.returncode == 0 and json.loads(result.stdout).get(key) is True
    except (OSError, ValueError, AttributeError, subprocess.TimeoutExpired):
        return False

def probe_optional():
    return probe_command(optional_command(), "--probe-cuda", "cuda")

def job_command(request, ready):
    if request.get("architecture") not in ("bs-roformer", "melband-roformer"): return None
    if request.get("device") in ("cuda", "auto") and ready: return optional_command()
    return None
