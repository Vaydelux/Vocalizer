# Vocalizer — install, attach local models and extract vocals

## 1. Install the standalone Windows EXE

Open [Vocalizer Releases](https://github.com/Vaydelux/Vocalizer/releases) while signed in to GitHub with repository access. Select the latest qualified main draft and download the asset ending in `-Windows-x64-Setup.exe`, not the Debug ZIP or a GitHub Actions artifact ZIP. Run Setup and launch Vocalizer from the Start menu. The installer includes Electron, FFmpeg/FFprobe and the CPU inference worker. You do not need to clone the app source, install Python/Bun, or rebuild it to use models. The current EXE is an unsigned internal preview; never disable Windows security globally. Public distribution remains blocked pending the documented gates.

## 2. Keep your cloned models separate

If you already cloned the model collection, leave it intact at a stable absolute path, e.g. `C:\Models\roformer-models`. If you prefer to keep it under your local Vocalizer source checkout, use the ignored `local-models/` folder (not needed for the installed app). The installer does not scan the Git repository or register all model folders automatically.

```text
C:\Models\roformer-models\
  bs_roformer\
    multistem\
      config.yaml
      model.safetensors
    vocals_viperx\
      config.yaml
      model.safetensors
  mel_band_roformer\
    vocals_viperx\
      config.yaml
      model.safetensors
    vocals_kj\
      config.yaml
      model.safetensors
    ...other model folders
```

Both files must be actual local regular files, not shortcuts or symbolic links, with these exact names in the same folder. Never mix the config from one variant with another model's weights. Do not commit or upload the weights to Vocalizer, even if their download was public. Keep the original model collection's license and attribution files.

If the collection uses Git LFS and you cloned only its pointers, open PowerShell in the **model collection** (not Vocalizer), then use:

```powershell
git lfs install
git lfs pull
Get-Item '.\mel_band_roformer\vocals_viperx\model.safetensors' |
  Select-Object Name, Length
Test-Path '.\mel_band_roformer\vocals_viperx\config.yaml'
```

If `git lfs` is unavailable, install Git LFS from https://git-lfs.com/ first. A tiny text pointer is not a real checkpoint; a complete safetensors file normally contains substantial binary tensor data. The worker validates the header and matches tensors strictly when starting a job.

## 3. Choose the right model

| Existing folder | Select in Stem Splitter | Intended use |
| --- | --- | --- |
| mel_band_roformer/vocals_viperx | Mel-Band RoFormer — Local Vocals | First vocal extraction trial |
| mel_band_roformer/vocals_kj | Mel-Band RoFormer — Local Vocals | Compare vocal quality |
| mel_band_roformer/vocals_becruily | Mel-Band RoFormer — Local Vocals | Compare vocal quality |
| mel_band_roformer/vocals_unwa_ft | Mel-Band RoFormer — Local Vocals | Compare vocal quality |
| bs_roformer/vocals_viperx | BS-RoFormer — Local Vocals | Alternative architecture |
| mel_band_roformer/instvoc_duality | Mel-Band RoFormer — Local Vocals | Try only if YAML declares supported two-stem semantics |
| mel_band_roformer/inst_becruily | Mel-Band RoFormer — Local Vocals | Instrumental-target model, if supported by actual YAML |
| bs_roformer/multistem | BS-RoFormer — Local 4-Stem | Four-stem separation, not necessary for voice only |
| mel_band_roformer/4stems_large | Mel-Band RoFormer — Local 4-Stem | Four-stem separation, high resource demand |
| mel_band_roformer/denoise or dereverb | None | Dedicated output contracts not implemented; do not relabel as vocals |

Folder names indicate intended use, not a guarantee of compatibility. The actual YAML and checkpoint must satisfy the worker's architecture, target-stem and strict state-dict checks. These real model variants have not each been individually qualified. Do not rename or alter a checkpoint to bypass errors.

## 4. Extract singing vocals — exact application steps

1. Open the installed Vocalizer desktop application, not the browser development preview.
2. In Settings choose WAV 24-bit as the preferred export format (or WAV 16-bit if disk space is limited). Keep concurrent inference at one job.
3. Home → Import a legally usable song (WAV, FLAC or MP3). For a first test use Cutter to export a 15–30-second sample and import it. Wait until Ready.
4. Open **Stem Splitter / Splitter** in the sidebar. Select the imported track.
5. Click **Check runtime** if needed. The CPU worker must be available.
6. Under **Separation Model**, choose **Mel-Band RoFormer — Local Vocals**.
7. Keep both **Vocals** and **Instrumental** selected. The two-stem contract requires both, even if you only want the voice.
8. Click **Browse** and select `C:\Models\roformer-models\mel_band_roformer\vocals_viperx\model.safetensors`. Vocalizer derives the sibling `config.yaml` automatically; no manual copy into AppData or Model Manager registration is needed.
9. Select **Auto** (or **CPU Only** for the qualified baseline) and **Balanced (Recommended)**. RoFormer uses the YAML's actual chunk length and overlap; choosing Low Memory does not shrink its model parameters or override those settings.
10. Click **Start Multi-Stem Separation (2 Stems)**. When the folder picker appears, choose a new writable directory, for example `C:\Audio\Vocalizer\Song-01\`.
11. Watch **Processing Queue** for progress/errors. The app writes real audio files to the selected folder. With auto-route enabled, completed stems also open in the Multi-Track Mixer.
12. Open the destination folder and play the Vocals WAV (the isolated voice) and Instrumental WAV separately. In Mixer, solo the Vocals lane if you want to hear only the voice. Keep the original recording intact. Queue's **Save stem manifest** saves JSON metadata, not the actual audio; the WAV files are already on disk.

If you try a different model on the same song, choose a new output folder rather than overwriting existing outputs. Repeat with a full song only after short-test success.

## 5. Older laptop / GeForce 940M: faster alternative

Vocalizer's qualified bundled runtime is CPU-only. Optional experimental CUDA and DirectML paths require a separate trusted local runtime (see [adaptive acceleration](features/ADAPTIVE_ACCELERATION.md)); physical GPU acceptance is pending. The 940M is unsupported by the selected CUDA wheels, but DirectML compatibility is tested at runtime. Processing time depends mainly on CPU, RAM and model size. Keep one job, close memory-intensive apps, and start with a short clip. RoFormer and MDX currently accept up to 15 minutes and 256 MiB per input. These limits are caps, not a promise every machine can process a full-length file.

For a lower-resource first trial, use the verified MDX-Net checkpoint:

- [UVR-MDX-NET-Inst_HQ_5.onnx](https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/UVR-MDX-NET-Inst_HQ_5.onnx) (59,074,342 bytes).
- Verify SHA256 in [the provenance record](../inference/models/PROVENANCE.md). Keep the exact original filename and store it outside the source repository.
- Home → Import → **Vocal Remover / Remover** → choose track → **Choose local model file** → select the ONNX model → select profile → Start → choose output folder.
- Both stems are generated on CPU by default with the standard launcher, or optional DirectML when explicitly provisioned and selected by Auto. Listen to the Vocals file. Alternatively select **MDX-Net HQ 5 (Vocal & Instrumental)** in Splitter.

MDX uses fixed native ONNX dimensions; legacy profile labels referring to 128/256 segments do not describe the current fixed-size execution. Thorough increases overlap; a smaller neural network is a more meaningful memory-saving measure. The known MDX model, hash, packaged inference and Windows installer passed CI. Real song quality and hardware timing remain machine-dependent.

## 6. Troubleshooting

| Error or symptom | What to check |
| --- | --- |
| CPU worker unavailable | Run the latest installed desktop EXE; Check runtime; reinstall from qualified draft if files are missing. |
| Model not found / invalid header | Check both sibling files and Git LFS download; select the actual model.safetensors. |
| Architecture unsupported | Use the correct family and matching two-/four-stem preset; do not edit tensor names or fake stem labels. |
| Out of memory / very slow | Try MDX, a smaller checkpoint, one job and a short clip; RoFormer profiles cannot reduce weight memory. |
| Start disabled | Select a Ready track, available worker, compatible model and all required stems. |
| Output exists / encoding failure | Choose a new writable folder and check free space. |
| No voice / residual instruments | Compare real outputs and another compatible vocals model; separation quality varies by recording. |
| Job failed | Open Processing Queue and preserve its error details; note selected folder, architecture and file size, not private audio or weights. |

For full technical constraints see [RoFormer local models](ROFORMER_LOCAL_MODELS.md), [Quick Help](QUICK_HELP.md), and [Windows acceptance](WINDOWS_ACCEPTANCE.md). This guide does not grant model redistribution rights.

**Model Manager warning:** Older builds show `Registered · inference unavailable` and `none has a bundled runtime` in the optional metadata inspector. These are stale registry messages, not a test of the native worker or your checkpoint. Use Splitter directly. A large model may also exceed the browser's hashing memory; to verify its full digest separately, use `Get-FileHash -Algorithm SHA256 'C:\Models\roformer-models\mel_band_roformer\vocals_viperx\model.safetensors'`. This is not required to register or attach RoFormer weights.

## Optional CUDA candidate
See [CUDA acceleration](features/CUDA_ACCELERATION.md). The standard installer stays CPU-only by default. Optional RoFormer CUDA requires an explicit local launcher and matching source checkout; actual GPU acceptance is pending. The 940M is unsupported by the chosen CUDA 12.8 wheels.
