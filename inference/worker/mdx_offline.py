"""Offline adapter for the single SHA-256-pinned MDX-Net checkpoint.

Build-time metadata is reduced to one verified model record. Never use upstream
download/catalog methods or user-writable metadata next to the checkpoint.
"""
from pathlib import Path
import hashlib
import json
import math
from errors import WorkerError
from local_model import MODEL_FILENAME, MODEL_SHA256, require_local_mdx_model

METADATA_NAME = "mdx-verified-metadata.json"
UPSTREAM_REV = "3826b05b570dbd4fbedbc807758803b35348ba1b"

def uvr_key(path: Path) -> str:
    with path.open("rb") as stream:
        stream.seek(max(0, path.stat().st_size - 10240000))
        return hashlib.md5(stream.read(10240000), usedforsecurity=False).hexdigest()

def validate_metadata(record: dict) -> dict:
    if not isinstance(record, dict):
        raise WorkerError("model-corrupted", "MDX metadata record must be an object.")
    keys = ("compensate", "mdx_dim_f_set", "mdx_dim_t_set", "mdx_n_fft_scale_set", "primary_stem")
    if any(key not in record for key in keys):
        raise WorkerError("model-corrupted", "Incomplete MDX metadata.")
    data = {key: record[key] for key in keys}
    f, t, fft = (data[k] for k in keys[1:4])
    gain = data["compensate"]
    if (type(f) is not int or type(t) is not int or type(fft) is not int
        or not 1 <= f <= fft // 2 + 1 or not 7 <= t <= 9 or not 1024 <= fft <= 16384
        or type(gain) not in (int, float) or not math.isfinite(gain) or not 0 < gain <= 3
        or data["primary_stem"] not in ("Vocals", "Instrumental", "Other")):
        raise WorkerError("model-corrupted", "Unsupported MDX metadata values.")
    return data

def load_offline_metadata(checkpoint: Path, metadata_path: Path | None = None) -> dict:
    file = metadata_path or Path(__file__).resolve().with_name(METADATA_NAME)
    try:
        if file.stat().st_size > 16384:
            raise ValueError("metadata too large")
        value = json.loads(file.read_text(encoding="utf-8"))
        if value["sha256"] != MODEL_SHA256 or value["uvrKey"] != uvr_key(checkpoint) or value["upstreamRevision"] != UPSTREAM_REV:
            raise ValueError("metadata identity mismatch")
        return validate_metadata(value["parameters"])
    except WorkerError:
        raise
    except (OSError, ValueError, KeyError, TypeError) as exc:
        raise WorkerError("model-corrupted", "Verified offline MDX metadata is missing or invalid. Reinstall the qualified worker.") from exc

def offline_separator_class(base, checkpoint: Path, metadata: dict):
    class OfflineSeparator(base):
        def download_file_if_not_exists(self, url, output_path):
            raise WorkerError("model-not-found", "Network model downloads are disabled in Vocalizer.")

        def download_model_files(self, model_filename):
            if model_filename != MODEL_FILENAME:
                raise WorkerError("architecture-unsupported", "Unapproved MDX model.")
            # Recheck exact bytes at load; no upstream catalog or writable config.
            verified = require_local_mdx_model(model_filename, str(checkpoint))
            self.model_is_uvr_vip = False
            self.model_friendly_name = "MDX-Net Inst HQ 5"
            return model_filename, "MDX", self.model_friendly_name, str(verified), None

        def load_model_data_using_hash(self, model_path):
            if Path(model_path).resolve() != checkpoint.resolve():
                raise WorkerError("model-corrupted", "Unexpected MDX model path.")
            return dict(metadata)

        def setup_accelerated_inferencing_device(self):
            # Explicit CPU-only policy, even if a developer host has a GPU.
            import torch
            self.check_ffmpeg_installed()
            self.preload_onnxruntime_dependencies()
            self.torch_device = torch.device("cpu")
            self.torch_device_cpu = self.torch_device
            self.torch_device_mps = None
            self.onnx_execution_provider = ["CPUExecutionProvider"]
    return OfflineSeparator
