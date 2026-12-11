# Optional NVIDIA CUDA acceleration

Status: requested; not implemented or qualified at this documentation checkpoint.

Goal: accelerate local RoFormer vocal extraction on supported NVIDIA hardware while preserving the qualified CPU-only installer and its offline behavior. User reported successful full-song CPU RoFormer extraction; observed window interval was about 124 seconds on the older laptop (not a formal benchmark).

Current implementation: `inference/worker/roformer_service.py`, `inference/worker/runtime_detection.py`, `electron/main/services/inference-worker.ts`, `electron/main/ipc/index.ts`, `src/features/studio/splitter-view.tsx`. These currently constrain execution to CPU. CUDA hardware detection alone does not establish an executable device path.

Required before declaring GPU support: actual device capability verification, explicit device selection and truthful device reporting, strict safetensors validation, bounded resources, unchanged cancellation/output/security controls, documented installation and fallback behavior, qualified CPU regression and actual GPU inference evidence. No silent CPU fallback for explicitly requested CUDA; no claims about exact processing time before measurement. No paid runner, certificate or GPU purchase authorized by this document. GPU runtime distribution must receive its own security and licensing disposition. Update this reference alongside every CUDA implementation change.
