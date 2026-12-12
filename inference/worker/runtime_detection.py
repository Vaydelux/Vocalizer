"""CPU runtime versions; optional CUDA is probed separately by the parent."""
from __future__ import annotations
def detect_runtimes() -> tuple[list[str], list[str]]:
    runtimes: list[str] = []
    try:
        import onnxruntime as ort
        runtimes.append(f"onnxruntime:{ort.__version__}")
    except (ImportError, OSError): pass
    try:
        import torch
        runtimes.append(f"torch:{torch.__version__}")
    except (ImportError, OSError): pass
    return runtimes, ["cpu"]
