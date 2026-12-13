# Optional NVIDIA CUDA acceleration — RoFormer
Status: merged experimental path, PR #47 (5c5fbbc); source run 48964359547 and Windows CPU regression run 48964359536 passed. Actual GPU acceptance pending. No GPU build distributed. The qualified CPU installer remains the default.

## User workflow
Use the matching trusted Vocalizer source checkout and installed EXE built from this change. Windows x64, Python 3.12 x64, supported modern NVIDIA GPU and driver, ample disk space for a separate multi-GB CUDA wheel set. RTX 3060/4060/5060 class are targets, not certified devices. Maxwell GeForce 940M is outside the selected CUDA 12.8 wheel support. No automatic GPU installation or spending.

Close Vocalizer. In PowerShell at the trusted checkout:
```powershell
.\scripts\enable-cuda.ps1 -VocalizerExe 'C:\path\to\Vocalizer.exe' -Install
```
Substitute your installed executable, not Setup.exe. Later launches omit -Install. Normal Start menu launch retains the bundled CPU-only worker. The launcher checks a real GPU tensor/FFT before opening the app. Do not bypass execution policy or install unknown scripts.

Import audio, open Splitter, select the matching RoFormer architecture and model.safetensors beside config.yaml, choose CUDA GPU (experimental) or Auto, select both stems and start. CPU Only always uses the frozen CPU worker in the installed application. HTDemucs remains CPU-only. MDX has a separate [experimental DirectML path](ADAPTIVE_ACCELERATION.md). The progress stage and result device must report CUDA for a CUDA run.

## Implementation and failure policy
- `scripts/enable-cuda.ps1` provisions isolated `.venv-cuda` from official PyTorch CUDA 12.8 wheels (matched Torch 2.10.0/torchvision 0.25.0/torchaudio 2.10.0) and `inference/requirements/cuda.txt`; no weights or CUDA DLLs shipped in CPU installer. Source: https://pytorch.org/get-started/previous-versions/.
- `inference/worker/cuda_runtime.py` checks actual CUDA FP32 tensor and FFT on device 0, rejects pre-Volta hardware, isolates frozen DLL search path for explicitly configured external Python. Trusted launcher sets process environment paths; renderer cannot choose an interpreter or arbitrary command. Only use a matching trusted checkout. Parent `main.py` dispatches only RoFormer auto/CUDA jobs to the isolated interpreter; CPU jobs retain existing frozen worker. Same protocol, child cancellation, scratch ownership, strict YAML/safetensors validation, output validation, and no-overwrite publication.
- `roformer_service.py` moves strictly loaded FP32 model and per-window tensors to CUDA, returns results to disk-backed CPU overlap-add. MSST attention uses PyTorch SDPA on GPU. No FP16/TF32 guarantee, no checkpoint conversion or batching; numerical stability first. Auto falls back if initial GPU capability, model transfer or the first inference window fails before any PCM is emitted. Later inference failure stops the job; never mix CPU/GPU results after output has begun. Explicit CUDA errors rather than silently running CPU. VRAM exhaustion produces typed error; choose smaller checkpoint or CPU. No promise that all checkpoint sizes fit.
- `electron/main/services/inference-worker.ts` and `electron/main/ipc/index.ts` expose probed devices and restrict CUDA to RoFormer. `src/features/studio/splitter-view.tsx` enables the existing selector only after probe; disabled otherwise. Existing UI keyboard behavior/layout stays intact.

## Verification
Source tests: python -m unittest discover -s tests -p "test_*.py" -v; normal Windows workflow must still qualify CPU. Real GPU fixture (on supported hardware with optional venv and bundled FFmpeg):
```powershell
.\.venv-cuda\Scripts\python.exe scripts/smoke-local-roformer.py --exe .venv-cuda/Scripts/python.exe --script inference/worker/main.py --device cuda --ffmpeg 'C:\path\to\ffmpeg.exe' --ffprobe 'C:\path\to\ffprobe.exe'
```
Requires both genuine synthetic RoFormer outputs and deviceUsed=cuda. Then test actual user model, compare quality and elapsed time with CPU, test cancellation and installed launcher/protocol, record GPU/driver, VRAM and exact build. Source CI cannot certify actual GPU performance. No physical GPU or paid runner provided. Optional dependency security/license review remains outstanding, as do existing public distribution gates. Do not publish GPU package or claim production readiness without acceptance.

### Actual frozen-parent hardware qualification and benchmark
After installing the corresponding EXE and local CUDA runtime, run the following on a supported NVIDIA machine with your own lawful checkpoint and short test WAV. Choose fresh output folders for each run. The verifier requires the actual frozen worker handshake, advertised device, real separation through the parent/child protocol, unique verified output stems, and exact deviceUsed with no fallback. It reports elapsed wall time including initialization; compare CPU and CUDA using identical checkpoint/input and format. This is not an SDR/perceptual-quality metric.

```powershell
.\.venv-cuda\Scripts\python.exe scripts/verify-separation.py --worker-exe 'C:\path\to\resources\inference\inference-worker.exe' --cuda-python .venv-cuda/Scripts/python.exe --architecture melband-roformer --device cuda --model-path 'C:\Models\vocals\model.safetensors' --input 'C:\Audio\sample.wav' --out 'C:\Audio\gpu-test' --ffmpeg-path 'C:\path\to\ffmpeg.exe' --ffprobe-path 'C:\path\to\ffprobe.exe' --timeout 1800
```
For CPU, omit --cuda-python and use --device cpu with a different --out. Actual GPU qualification remains pending; no GPU CI runner has been purchased or configured.
