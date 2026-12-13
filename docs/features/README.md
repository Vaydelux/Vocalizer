# Functionality reference index

**Read this first when reviewing or changing a feature.** See [AGENTS.md](../../AGENTS.md) for the mandatory definition of done. Each entry links a canonical reference. Update the reference and this index with implementation changes, actual verification evidence and outstanding limitations. Existing guides are reused; this is an initial index, not an assertion that every existing feature has completed a documentation audit.

| Functionality | Canonical reference | Evidence / status |
|---|---|---|
| Installation, local models and vocal extraction | [Vocal extraction setup](../VOCAL_EXTRACTION_SETUP.md) | Windows CPU installer qualified; user reported successful full-song RoFormer extraction |
| Local BS/Mel-Band RoFormer | [RoFormer](../ROFORMER_LOCAL_MODELS.md) | CPU packaged synthetic qualification; individual user checkpoints vary |
| HTDemucs four-stem | [HTDemucs](../DEMUCS_V4_OFFLINE.md) | Packaged CPU qualification; real device acceptance pending |
| MDX-Net and worker protocol | [Inference worker](../../inference/README.md) | Packaged CPU qualification |
| Model inspection and selection | [Vocal extraction setup](../VOCAL_EXTRACTION_SETUP.md), [Quick Help](../QUICK_HELP.md) | PR #46 qualified; metadata-only registry |
| Editor, recording, mixer, queue and UI workflows | [Quick Help](../QUICK_HELP.md) | Existing combined guide; split into dedicated references when materially changed |
| File-backed mixer | [File-backed mixer](../FILE_BACKED_MIXER.md) | Existing guide |
| Project save and recovery | [Project V2](../PROJECT_V2_RECOVERY.md) | Existing guide |
| Waveform cache | [Waveform cache soak](../WAVEFORM_CACHE_SOAK.md) | Existing guide |
| MP3 inference exports | [MP3 bitrate](../INFERENCE_MP3_BITRATE.md) | Existing guide |
| Windows packaging and signing | [Initial release](../INITIAL_RELEASE.md), [Setup](../PREREQUISITES_AND_SETUP.md) | Unsigned installer qualified; signing unverified with real certificate |
| FFmpeg distribution | [FFmpeg distribution](../FFMPEG_DISTRIBUTION.md) | Corresponding-source clearance outstanding |
| Performance and quality | [Quality benchmark](../QUALITY_BENCHMARK.md) | Use measured evidence only |
| Optional NVIDIA CUDA | [CUDA acceleration](CUDA_ACCELERATION.md) | PR #47 merged after CPU qualification; strict frozen-parent GPU verifier added; real GPU acceptance pending |
| Adaptive CPU/GPU selection and MDX DirectML | [Adaptive acceleration](ADAPTIVE_ACCELERATION.md) | Candidate implemented; source/Windows regression and actual hardware acceptance pending |
| Inference timing | [Inference timing](INFERENCE_TIMING.md) | Merged; main Windows CPU qualification passed |

## Reference template

Use an existing canonical document if one exists. Otherwise create a feature-slug Markdown file with these sections:

- Purpose and scope
- User workflow and UI behavior
- Implementation entry points, contracts, dependencies and data flow
- Security, privacy, licensing and resource limits
- Failure handling and fallback
- Run and verification instructions
- Evidence, status and unresolved limitations

Keep it concise, accurate and linked from this index.
