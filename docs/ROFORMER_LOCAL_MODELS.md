# Local BS-RoFormer / Mel-Band RoFormer checkpoint preview

This feature is designed for **existing local** `model.safetensors` and
`config.yaml` pairs. The model files are not part of Vocalizer's repository,
the Windows debug ZIP, or any model-download feature. They are never uploaded.

For the exact installer, cloned-model path, UI controls and first vocal extraction, see [the step-by-step setup guide](VOCAL_EXTRACTION_SETUP.md).

## Model folder layout

Keep the directory structure unchanged:

```text
local/
├── bs_roformer/
│   ├── multistem/
│   │   ├── model.safetensors
│   │   └── config.yaml
│   └── vocals_viperx/
│       ├── model.safetensors
│       └── config.yaml
└── mel_band_roformer/
    ├── vocals_viperx/
    │   ├── model.safetensors
    │   └── config.yaml
    ├── 4stems_large/
    │   ├── model.safetensors
    │   └── config.yaml
    └── ...other locally downloaded variants
```

## Use with the installed Windows desktop build

1. Import a **legally usable track (15 minutes maximum, 256 MiB maximum)** in Home.
2. Open **Stem Splitter**. The default model choice is local Mel-Band RoFormer
   vocals. Choose BS-RoFormer Vocals or a matching 4-Stem preset instead as
   appropriate for the actual model.
3. Choose the corresponding `model.safetensors` file from the existing folder.
   Vocalizer uses the sibling `config.yaml`; do not rename files or change
   their structure.
4. Select **CPU** (CUDA/DirectML is not yet enabled), then an export format and
   processing profile. The current RoFormer CPU preview uses the YAML's chunk
   length and overlap. Profiles do not override the model architecture.
5. Start separation and pick a writable **new destination directory**. Check
   Processing Queue for progress or a structured error.
6. Play the saved Vocals/Instrumental or Vocals/Drums/Bass/Other files. The
   files should be distinct and have the same measured duration as your source.
   Test repeat runs, cancellation, and changing models before longer use.

## Compatibility limits and honest errors

- The model family is detected from architecture parameters *inside the YAML*
  (BS: `freqs_per_bands`; MelBand: `num_bands`). Folder names are only for
  your convenience. An incompatible family or missing companion config fails.
- Only verified **vocals + instrumental** or **vocals + drums + bass + other**
  stem naming is enabled. The `denoise`, `dereverb`, custom instrumental,
  guitar/piano, or other specialized configurations must receive their own
  truthful output labels/workflows before becoming selectable as those jobs.
- RoFormer weights are loaded through the **safetensors** parser followed by
  **strict** PyTorch state-dict matching. Serialized Python/pickle checkpoints,
  unknown YAML Python tags, auto-downloads and silent partial parameter loading
  are prohibited.
- The bounded full-song candidate supports up to 15 minutes and 256 MiB. Rolling overlap-add uses model-window-sized buffers; decoded PCM and float stems are staged on disk. Large checkpoints may still exceed available RAM. Packaged and physical qualification remain necessary.
- Vocalizer bundles an MIT-licensed MSST-compatible inference architecture
  alongside `BS-RoFormer==1.4.0`. Converted MSST models use the matching
  original topology, including `mlp_expansion_factor: 2` where specified.
  Modern upstream-only architecture settings use the corresponding upstream
  class instead. See `inference/worker/msst_roformer/LICENSE` for the retained
  copyright and license.
- Some converted checkpoints may still use a different key namespace or custom
  model head that is **not** implemented. A strict state-dict mismatch is
  reported explicitly; Vocalizer never loads only a subset of the weights.
  Do **not** rename, convert, or discard your weights to circumvent this.
  Loading the actual checkpoint on your Windows computer remains necessary
  before saying that variant works.
- Windows CI generates original small MSST BS-RoFormer and Mel-Band
  RoFormer safetensors checkpoints, then verifies real model inference through
  the packaged worker, the two possible single-target output shapes, and
  decoded audio files. These *synthetic* checks do **not** prove that your
  actual checkpoints have compatible tensor names/shapes or good music
  separation quality. Test those files locally before a public release.
- FFmpeg decoding writes bounded PCM into private job scratch, not a whole-song RAM buffer. Disk space is checked before processing; the shared peak-safety gain is applied during final encoding.
- RoFormer now preserves **relative loudness across all generated stems**:
  tracks already within the PCM peak ceiling are not changed. If any stem's
  samples exceed the integer-audio output ceiling, every stem gets the same
  attenuation rather than independent normalization. This protects the
  vocal/instrumental balance in the mixer. It is peak safety, not dynamic
  loudness mastering, volume enhancement, or a guarantee of perfect model
  separation.
- Windows CI verifies actual 24-bit PCM exports using original synthetic
  signals with deliberately unequal peaks, including preserved stem-to-stem
  ratio and no clipping after encoding.

## Troubleshooting

- **Model not found** — verify `model.safetensors` and `config.yaml` are
  regular sibling files in the same directory, not shortcuts/symlinks.
- **Architecture unsupported** — check the preset family and the actual
  config's `num_bands` / `freqs_per_bands`. If strict state-dict loading
  reports a mismatch, the checkpoint requires an architecture-matched runtime.
- **Low memory** — use a short clip, close memory-intensive applications and
  choose a smaller compatible model. Do not assume `low-memory` profile
  reduces neural-network parameter memory.
- **Incorrect stems** — output-label verification blocks unknown semantics;
  no arbitrary denoise stem will be passed off as "Vocals".

Source references: AEmotionStudio's model collections and lucidrains
BS-RoFormer architecture (license and redistribution terms should be reviewed
for each actual checkpoint before redistribution).

Optional experimental GPU path: [CUDA acceleration](features/CUDA_ACCELERATION.md). CPU remains the qualified default; GPU compatibility and quality require hardware verification.
