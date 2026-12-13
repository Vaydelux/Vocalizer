"""Real separation service — wraps `audio-separator` (python-audio-separator).

Performs genuine neural-network inference (ONNX Runtime for MDX-Net, PyTorch for
Demucs/RoFormer). No results are fabricated. Output files are verified with
FFprobe before being reported as results.
"""

from __future__ import annotations
import os
import time
from typing import Any

from errors import WorkerError
from audio_encoding_options import require_mp3_bitrate

# Map a requested stem name to the audio-separator output-token convention.
# MDX-Net Inst-HQ produces two files named "<input>_(Vocals)_..." and
# "<input>_(Instrumental)_..." — these map to the canonical stem names.
STEM_TOKEN_MAP = {
    "Vocals": "Vocals",
    "Instrumental": "Instrumental",
    "Drums": "Drums",
    "Bass": "Bass",
    "Other": "Other",
    "Guitar": "Guitar",
    "Piano": "Piano",
}


class SeparatorService:
    def __init__(self) -> None:
        pass

    def separate(
        self,
        model_id: str,
        model_path: str,
        architecture: str,
        config_path: str | None,
        input_path: str,
        output_dir: str,
        requested_stems: list[str],
        output_format: str,
        device: str,
        on_progress,
        segment_size: int | None = None,
        profile: str = "balanced",
        mp3_bitrate: int = 320,
    ) -> tuple[list[dict[str, Any]], str, str, bool]:
        mp3_bitrate = require_mp3_bitrate(mp3_bitrate)
        if not os.path.isfile(input_path):
            raise WorkerError("inference-failed", f"Input file not found: {input_path}")
        if architecture == "demucs":
            if segment_size is not None or config_path is not None:
                raise WorkerError("architecture-unsupported", "Demucs uses validated local CPU profiles.")
            from demucs_service import separate_demucs
            return separate_demucs(model_id, model_path, input_path, output_dir,
                                   requested_stems, output_format, device, profile, on_progress,
                                   mp3_bitrate=mp3_bitrate)
        if architecture in ("bs-roformer", "melband-roformer"):
            from roformer_service import separate_roformer
            return separate_roformer(
                model_id, model_path, config_path, architecture,
                input_path, output_dir, requested_stems, output_format,
                device, profile, on_progress, mp3_bitrate=mp3_bitrate,
            )
        if architecture != "mdx-net":
            raise WorkerError("architecture-unsupported", "This model architecture is not integrated.")
        if device not in ("cpu", "auto", "directml"):
            raise WorkerError("device-unsupported", "MDX supports CPU and optional DirectML.")
        from mdx_service import separate_mdx
        return separate_mdx(model_id, model_path, input_path, output_dir,
                            requested_stems, output_format, device, profile,
                            on_progress, segment_size=segment_size,
                            mp3_bitrate=mp3_bitrate)

    @staticmethod
    def _cleanup(paths: list[str]) -> None:
        for p in paths:
            try:
                if os.path.isfile(p):
                    os.remove(p)
            except OSError:
                pass
