# -*- mode: python ; coding: utf-8 -*-
# PyInstaller spec for the Local Audio Studio inference worker (Windows x64).
#
# Build on a Windows host with the CPU-only environment from
# inference/requirements/cpu.txt installed:
#   pip install pyinstaller
#   pyinstaller inference/worker/inference-worker.spec --noconfirm
#
# Output (directory-based, easy to inspect/troubleshoot large ML deps):
#   inference-dist/windows-x64/
#     ├── inference-worker.exe
#     ├── _internal/          (onnxruntime DLLs, torch CPU, numpy, ...)
#     └── runtime-manifest.json
#
# NOTE: produced and verified only on Windows — this spec was NOT executed in
# the Linux development sandbox (PyInstaller cannot cross-compile).

import json
import os
from PyInstaller.utils.hooks import collect_data_files, collect_dynamic_libs, copy_metadata
from importlib import metadata
from pathlib import Path

block_cipher = None

datas = [
    # ONNX Runtime + torch CPU native libs are collected explicitly below.
]
datas += collect_data_files("onnxruntime")
datas += collect_data_files("audio_separator")
datas += copy_metadata("audio-separator")
datas += [(os.path.join(SPECPATH, "mdx-verified-metadata.json"), ".")]
# Retain actual license/notice files supplied by installed Python distributions.
# Inventory includes build dependencies; this is not redistribution clearance.
for dist in metadata.distributions():
    name = dist.metadata.get("Name", "unknown")
    safe_name = "".join(c if c.isalnum() or c in "._-" else "_" for c in name)
    for item in dist.files or []:
        parts = Path(str(item)).parts
        if not parts or any(p in ("..", ".") for p in parts) or Path(str(item)).is_absolute():
            continue
        if not any(p.lower().startswith(("license", "licence", "copying", "notice")) for p in parts):
            continue
        actual = Path(dist.locate_file(item))
        if actual.is_file() and actual.stat().st_size <= 8 * 1024 * 1024:
            datas.append((str(actual), os.path.join("licenses", "python", safe_name, *parts[:-1])))
datas += collect_data_files("demucs")
datas += collect_data_files("bs_roformer")
# MSST architecture is MIT-licensed and locally vendored. Ship the license
# beside the worker whenever the implementation is packaged.
datas += [(os.path.join(SPECPATH, "msst_roformer", "LICENSE"), "licenses/msst-roformer")]

binaries = []
binaries += collect_dynamic_libs("onnxruntime")
binaries += collect_dynamic_libs("torch")
binaries += collect_dynamic_libs("torchaudio")

hiddenimports = [
    "audio_separator",
    "audio_separator.separator",
    "audio_separator.separator.architectures.mdx_separator",
    "audioread",
    "audioread.ffdec",
    "audioread.rawread",
    "onnxruntime",
    "demucs",
    "demucs.pretrained",
    "demucs.apply",
    "demucs.states",
    "demucs.audio",
    "demucs.repo",
    "demucs.htdemucs",
    "demucs_service",
    "roformer_model",
    "roformer_service",
    "bs_roformer",
    "bs_roformer.bs_roformer",
    "bs_roformer.mel_band_roformer",
    "msst_roformer",
    "msst_roformer.bs_roformer",
    "msst_roformer.mel_band_roformer",
    "msst_roformer.attend",
    "safetensors",
    "safetensors.torch",
    "torchaudio",
    "yaml",
    "torch",
    "torchvision",
    "onnx2torch",
    "numpy",
    "scipy",
    "librosa",
    "soundfile",
    "pydub",
]

a = Analysis(
    [os.path.join(SPECPATH, "main.py")],
    pathex=[SPECPATH],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    runtime_hooks=[],
    excludes=["tkinter", "matplotlib", "pandas", "IPython", "jupyter"],
    cipher=block_cipher,
    noarchive=False,
)

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="inference-worker",
    debug=False,
    strip=False,
    upx=False,
    console=True,  # protocol goes over stdio; a console window is required
)

coll = COLLECT(
    exe,
    a.binaries,
    a.zipfiles,
    a.datas,
    strip=False,
    upx=False,
    name="inference-worker",
)

# The build workflow moves the onedir directory to
# inference-dist/windows-x64 and writes runtime-manifest.json there.
# This spec intentionally does not write artifacts back into source control.
