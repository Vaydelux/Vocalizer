"""Fixed-checkpoint MDX-Net CPU/optional DirectML ONNX execution without catalog or separator imports."""
from __future__ import annotations
import math
import os
import shutil
from contextlib import ExitStack
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from audio_encoding_options import stem_codec_args, require_mp3_bitrate
from audio_validation import probe, verify_audio_file
from errors import WorkerError
from inference_profiles import resolve_profile
from local_model import require_local_mdx_model
from mdx_offline import load_offline_metadata
from roformer_service import _decode_source, _render_windows, _run_ffmpeg, MAX_INPUT_BYTES, MAX_INPUT_SECONDS
from stem_export_levels import shared_pcm_export_gain

def predict_window(session, metadata, mixture):
    import numpy as np
    import torch
    fft = metadata["mdx_n_fft_scale_set"]
    bins = metadata["mdx_dim_f_set"]
    time_frames = 2 ** metadata["mdx_dim_t_set"]
    hop = 1024
    trim = fft // 2
    full = hop * (time_frames - 1)
    if mixture.shape != (2, full - 2 * trim):
        raise WorkerError("inference-failed", "Unexpected MDX window length.")
    tensor = torch.from_numpy(np.pad(mixture, ((0, 0), (trim, trim))))
    window = torch.hann_window(fft, periodic=True)
    with torch.inference_mode():
        spec = torch.stft(tensor, n_fft=fft, hop_length=hop, window=window,
                          center=True, return_complex=True)
        packed = torch.view_as_real(spec).permute(0, 3, 1, 2).reshape(1, 4, fft // 2 + 1, time_frames)
        packed = packed[:, :, :bins, :].contiguous()
        packed[:, :, :3, :] = 0
        result = session.run(None, {session.get_inputs()[0].name: packed.numpy()})[0]
        if result.shape != (1, 4, bins, time_frames) or not np.isfinite(result).all():
            raise WorkerError("inference-failed", "Invalid MDX ONNX output.")
        padded = torch.nn.functional.pad(torch.from_numpy(result), (0, 0, 0, fft // 2 + 1 - bins))
        complex_spec = torch.view_as_complex(padded.reshape(2, 2, fft // 2 + 1, time_frames)
                                            .permute(0, 2, 3, 1).contiguous())
        pred = torch.istft(complex_spec, n_fft=fft, hop_length=hop, window=window,
                           center=True, length=full).numpy()[:, trim:full-trim]
    target = pred * metadata["compensate"]
    other = mixture - target
    if metadata["primary_stem"] == "Instrumental":
        return {"Instrumental": target, "Vocals": other}
    if metadata["primary_stem"] == "Vocals":
        return {"Vocals": target, "Instrumental": other}
    raise WorkerError("architecture-unsupported", "Unsupported MDX primary stem.")

def separate_mdx(model_id, model_path, input_path, output_dir, requested_stems,
                 output_format, device, profile_name, on_progress,
                 segment_size=None, mp3_bitrate=320):
    require_mp3_bitrate(mp3_bitrate)
    codec = stem_codec_args(output_format, mp3_bitrate)
    if device not in ("cpu", "auto", "directml") or len(requested_stems) != 2 or set(requested_stems) != {"Vocals", "Instrumental"}:
        raise WorkerError("architecture-unsupported", "MDX requires a supported device and two distinct vocal/instrumental stems.")
    on_progress(None, "Verifying MDX checkpoint")
    checkpoint = require_local_mdx_model(model_id, model_path)
    metadata_path = os.environ.get("LAS_MDX_METADATA_PATH") if device != "cpu" and not getattr(__import__("sys"), "frozen", False) else None
    metadata = load_offline_metadata(checkpoint, Path(metadata_path) if metadata_path else None)
    resolve_profile(profile_name, segment_size)
    source = Path(input_path)
    if not source.is_file() or source.stat().st_size > MAX_INPUT_BYTES:
        raise WorkerError("inference-failed", "Select accessible audio under 256 MiB.")
    duration = float(probe(input_path).get("format", {}).get("duration") or "0")
    if not math.isfinite(duration) or not 0 < duration <= MAX_INPUT_SECONDS:
        raise WorkerError("inference-failed", "MDX supports audio up to 15 minutes.")
    on_progress(None, "Initializing MDX inference runtime")
    import onnxruntime as ort
    import torch
    import soundfile as sf
    threads = max(1, min(4, os.cpu_count() or 1))
    torch.set_num_threads(threads)
    expected = [1, 4, metadata["mdx_dim_f_set"], 2 ** metadata["mdx_dim_t_set"]]
    profile = SimpleNamespace(channels=2, sample_rate=44100,
        chunk_frames=1024 * (expected[3] - 1) - metadata["mdx_n_fft_scale_set"],
        overlap=4 if profile_name == "thorough" else 2,
        stems=("Vocals", "Instrumental"))
    destination = Path(output_dir)
    destination.mkdir(parents=True, exist_ok=True)
    suffix = "wav" if output_format in ("wav", "wav24") else output_format
    paths = {stem: destination / f"mdx_({stem}).{suffix}" for stem in profile.stems}
    if any(path.exists() for path in paths.values()):
        raise WorkerError("encoding-failed", "MDX destination already contains output.")
    required = math.ceil((duration + 1) * 44100) * 8 * 5 + 128 * 1024 * 1024
    if shutil.disk_usage(destination).free < required:
        raise WorkerError("encoding-failed", "Insufficient MDX scratch disk space.")
    emitted = []
    with TemporaryDirectory(prefix="mdx-", dir=destination) as staging:
        from directml_runtime import HybridMDX
        on_progress(None, "Loading verified ONNX model")
        session = HybridMDX(ort, checkpoint, threads, device, staging, on_progress)
        dims = session.get_inputs()[0].shape
        if len(dims) != 4 or any(isinstance(d, int) and d != e for d,e in zip(dims, expected)):
            raise WorkerError("model-corrupted", "ONNX dimensions do not match verified parameters.")
        raw_path = Path(staging) / "input.f32"
        on_progress(None, "Decoding local audio")
        frames = _decode_source(input_path, profile, duration, raw_path)
        intermediate = {stem: Path(staging) / f"{n}.wav" for n,stem in enumerate(profile.stems)}
        with ExitStack() as stack:
            raw = stack.enter_context(raw_path.open("rb"))
            sinks = {stem: stack.enter_context(sf.SoundFile(str(file), mode="w", samplerate=44100,
                     channels=2, format="WAV", subtype="FLOAT")) for stem,file in intermediate.items()}
            peaks = _render_windows(session, raw, frames, profile, sinks, on_progress,
                                    predict=lambda mix: predict_window(session, metadata, mix), label="MDX")
        actual_device, fallback = session.actual, session.fallback
        del session
        gain = shared_pcm_export_gain(peaks.values())
        created = []
        try:
            for stem in profile.stems:
                staged = Path(staging) / f"encoded-{stem}.{suffix}"
                command = [os.environ.get("LAS_FFMPEG_PATH", "ffmpeg"), "-hide_banner",
                           "-loglevel", "error", "-nostdin", "-n", "-protocol_whitelist", "file,pipe",
                           "-i", str(intermediate[stem])]
                if gain < 1.0:
                    command += ["-af", f"volume={gain:.15g}:precision=double"]
                _run_ffmpeg(command + codec + [str(staged)], timeout=300)
                verify_audio_file(str(staged), frames / 44100, expected_sample_rate=44100, expected_channels=2)
                os.link(staged, paths[stem])
                created.append(paths[stem])
                emitted.append({"stem":stem, "path":str(paths[stem])})
        except Exception:
            for file in created:
                file.unlink(missing_ok=True)
            raise
    on_progress(1.0, "MDX separation complete")
    return emitted, model_id, actual_device, fallback
