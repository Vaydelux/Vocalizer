# Vocalizer — engineering directive

Follow the existing Windows-first offline audio studio architecture. Next.js/React static renderer, sandboxed Electron preload, typed IPC, FFmpeg/FFprobe, isolated Python CPU inference. Authoritative release gates: docs/INITIAL_RELEASE.md and docs/WINDOWS_ACCEPTANCE.md. Preserve existing functionality, batch real fixes, avoid speculative redesign and redundant validation.

## Non-negotiable
- Main is the release integration branch. Never publish a production release from a PR or unverified build. CI may stage a draft only.
- Never bundle weights without exact redistribution permission and hash verification; local model import is not proof of redistribution rights. No automatic downloads, fabricated stems or unsupported GPU claims.
- Keep sandbox/context isolation, sender authorization, no-overwrite output publication, bounded buffers, cancellation and private scratch cleanup intact.
- Require source checks and packaged Windows smoke/inference qualification on the actual candidate; do not mark skipped tests passed. Use real clean Windows hardware for microphone/audio/offline acceptance.
- Preserve user audio and project files; do not rewrite history or delete branches without checking unique work.

## Mandatory functionality reference (definition of done)

- Before changing a functionality, read [the functionality index](docs/features/README.md), its linked Markdown reference, and the actual implementation. Treat source, tests and current evidence as authoritative when older documentation disagrees.
- Every new functionality and material change to an existing one must create or update a dedicated Markdown reference in `docs/features/<feature-slug>.md` (or an existing canonical guide linked from the index). Update it in the same commit/PR as the implementation. This applies to UI controls and workflows, backend/IPC, inference/model support, security, data/storage, performance, installers, integrations and platform capabilities.
- Include purpose and scope; entry points and exact source paths; user steps; data flow/contracts and dependencies; supported configurations, limits and fallback behavior; security/privacy/licensing constraints; how to run and test; evidence/status and unresolved issues. For UI features also record layout/responsiveness, states, accessibility and important design decisions. Link tests, workflows or actual measurements when available; distinguish implemented, tested and pending. Never invent results.
- Maintain the index with each feature's canonical reference and status. Reuse/update existing guides instead of creating duplicate documents. For a minor bug fix, update the affected reference rather than adding another file. For deleted functionality, remove or mark its reference retired. Do not generate documentation just to inflate scope.
- Reviewers and subsequent agents must check that implementation, feature reference, index and user-facing help agree. A new or materially changed feature without its reference is incomplete and must not be marked finished or release-ready. No credentials, private recordings, model weights or personal paths in documentation.
- Keep this rule active for future work, including optional CUDA support; preserve release gates and the working CPU baseline.

## Completion checkpoint — 2026-12-11
- Baseline main cc4bd656: source CI and Windows debug packaging passed Nov 12; installer and HTDemucs steps skipped on that run.
- Candidate changes: stage setup and debug ZIP from main; propagate the producer build date; qualify HTDemucs on main; clear closed Electron window reference; reconcile outdated model notes. Source validation passed; main Windows packaging is running.
- Remaining: clean-machine installer/GUI/microphone/real-song offline acceptance; actual user RoFormer compatibility and quality; model redistribution and FFmpeg/runtime notices/provenance; history exposure review; signing or explicitly accepted unsigned prerelease. No public release approval yet.

## Product quality rules
- Use original unified waveform branding, semantic light/dark tokens, restrained surfaces, real action labels, keyboard focus and responsive layouts. Keep high-density audio controls usable; no decorative animation on waveform/mixer surfaces.
- No claims of enterprise certification or guaranteed saves without evidence. Confirm destructive project replacement; preserve source media; surface actual errors and success through mounted notifications.
- Keep library rendering bounded and every workflow discoverable; verify desktop keyboard, scaling, real audio and installation on clean Windows before release.

- Desktop project saves use a main-owned dialog, bounded metadata, exclusive first-save publication, confirmed write completion, and atomic revision replacement only for a file saved in this session that still matches its recorded digest. Save As never overwrites an existing file. Browser downloads remain unverified. The permission policy is limited to trusted audio capture and sanitized clipboard writes; real microphone qualification remains required.

- Quality PR #43: Electron permission handler now narrows the media-request type explicitly. Installer lifecycle smoke runs on PR and main, including actual installed runtime launch and uninstall. Neither these changes nor physical hardware acceptance is declared passed before evidence.

- Follow-up full-song RoFormer candidate: disk-backed input and float outputs, rolling overlap-add, scratch disk preflight, 15-minute/256 MiB limit, shared peak gain and >30-second packaged regression. Preserve CPU-only/strict model matching and current PR qualification; do not claim real checkpoint quality before testing.

- Record a resolved build-environment dependency/license inventory and frozen lockfile per Windows build. Metadata alone does not grant redistribution rights, identify all packaged components, or establish absence of vulnerabilities. Security advisory and model/runtime notice review remain open.

- PR #43 qualified source and Windows installer lifecycle at bfde08d (runs 48630742911 and 48630742822), merged into main at 1a90300. Earlier unsigned draft EXE is available; no public release approval.
- Follow-up restricts packaged Chromium HTTP(S)/WebSocket/FTP requests and explicitly limits app-owned FFmpeg input protocols. This does not establish OS-level confinement of third-party libraries, network shares or subprocesses; physical disconnected acceptance remains required. Capture FFmpeg version, license output and hashes as provenance evidence; not a redistribution clearance.

## Security release blocker — 2026-12-11
- PyTorch 2.5.1 is affected by CVE-2025-32434 and CVE-2026-24747 (upstream GHSA-53q9-r3pm-6pq6 / GHSA-63cw-57p8-fm3p). Candidate upgrades to matched CPU torch/torchaudio 2.10.0 and torchvision 0.25.0. This addresses the cited affected version ranges, not every dependency advisory. Require actual Windows worker, MDX, Demucs, RoFormer and installer requalification. Explicit weights_only=False is confined to immutable exact-hash official legacy Demucs bytes; never enable global unrestricted deserialization. No model weights shipped.
- Historical db/custom.db at 532d399 contains zero live User and Post rows (24,576-byte SQLite file, table B-tree inspection); this is not a full history or deleted-page forensic clearance. Historical .env inspected earlier contained local DATABASE_URL. Do not rewrite history without explicit authorization.
- FFmpeg version/license evidence is not a substitute for corresponding-source and notices review; public production redistribution remains blocked.

- Main 1a90300 Windows run 48634420198 passed; draft setup updated. PR #44 d4ae2cc source and Torch 2.10.0 packaged worker, extended synthetic RoFormer, and real HTDemucs passed. MDX gate timed out without diagnostic output (48635386846); exact cause of timeout not established. Upstream audio-separator v0.47.2 was confirmed to fetch a catalog plus VR/MDX parameter tables despite local weights. The candidate replaces those paths with exact-hash pinned build-time metadata, explicit CPU ONNX native dimensions, bounded fixture downloads and deadline-controlled observable protocol verification. Qualification required; do not bypass MDX gate.

- 90492c1 Windows metadata preparation passed; source CI found one legacy mock missing the newly mandatory offline MDX metadata fixture. Corrected that model-free test and added missing/mismatched metadata regression; production hash/metadata guards unchanged. Windows PR concurrency now preserves a running qualification while a newer candidate queues. Added exact resolved dependency advisory evidence (not a pass on nonzero or skipped results), bundled supplied Python notices, FFmpeg build notices and SHA256SUMS release evidence. These are release controls, not public redistribution clearance.

- 90492c1 Windows build verified metadata and genuine HTDemucs/RoFormer but MDX timed out after successful parent handshake and no job progress. Root cause not conclusively isolated. Direct fixed-checkpoint ONNX/STFT path removes the high-level separator startup dependency; child emits progress before service import, uses isolated stdin, and parent emits a terminal error if a child exits without a terminal response. Require both direct frozen MDX and parent protocol qualification, no gate bypass. Existing aef1e11 build preserved; no main merge until latest candidate qualifies.

- Runs 48642960212 and 48645277826 failed at advisory evidence collection, not MDX or compilation. pip-audit reported two vulnerabilities in one dependency; PowerShell's implicit final native exit propagated Bun's advisory exit before upload. Explicitly validate and upload scanner JSON even on failure; only the internal evidence step exits successfully for valid reports, never a public release approval. Keep real scanner errors blocking. Direct MDX remains unqualified until the next Windows run reaches both tests.

- Main d04ac3d exact source and Windows qualification passed (48652453408, 48652453565); draft EXE 476,063,955 bytes plus portable ZIP and SHA256SUMS. User-requested packaging-only candidate stages static renderer, compiled Electron and exact Zod runtime, retains JS license notices, minifies preload syntax/whitespace, measures actual component sizes, and adds optional main-only Authenticode signing with mandatory signature validation if requested. No native inference trimming, auto-publication, certificate purchase or signing credential assumed; preserve existing Windows gates and public release blockers. Qualify candidate before merging.

- Documentation-only user setup: docs/VOCAL_EXTRACTION_SETUP.md is the EXE-first guide for local cloned RoFormer pairs and MDX voice isolation, linked from README/Quick Help/prerequisites. Correct outdated 30-second cap and MDX segment descriptions; do not promise per-checkpoint compatibility, GPU support, public redistribution or automatic model registration. No application runtime or installer changes in this documentation pass.

- User screenshots exposed obsolete Model Manager and in-app Splitter help claims about absent runtime, and an unbounded renderer checkpoint hash allocation. Clarify metadata-only registration, add direct navigation to actual local model pickers, update help to supported CPU inference, and cap WebCrypto inspection at 64 MiB with PowerShell digest guidance. No changes to inference validation, model execution, or licensing gates. Qualify Windows before replacing the installed EXE.

- Optional RoFormer CUDA candidate: see docs/features/CUDA_ACCELERATION.md. Local opt-in isolated interpreter/launcher, actual CUDA kernel probe, FP32 strict model transfer and MSST SDPA, explicit CUDA errors, CPU default/MDX/HTDemucs preserved, same worker IPC/cancellation. Source and Windows qualification required; no GPU hardware evidence or redistribution approval. No new GPU wheels in standard installer.

- PR #47 source and Windows CPU regression passed (48964359547, 48964359536); exact tree merged 5c5fbbc. Optional GPU remains experimental and unverified. Inference timing candidate uses real window completion timestamps and live elapsed display in inline and queue UI; no estimates during model loading or after stale progress. See docs/features/INFERENCE_TIMING.md.

- Extended scripts/verify-separation.py to exercise real RoFormer CPU/CUDA through the packaged parent, require advertised and actual requested device/no fallback, validate real outputs and log comparable wall time. Hardware qualification still pending. Default MDX CI invocation remains unchanged.

- User-authorized adaptive acceleration after frozen main a731597 (source 49052595172, Windows 49052595209 passed): default Auto selects a probed model-compatible optional GPU backend, otherwise CPU. MDX DirectML uses CPU audio processing/unsupported graph operations plus observed GPU graph kernels; RoFormer CUDA uses CPU audio staging with GPU model. Separate local venvs, no GPU binary redistribution, no model downloads, no duplicate full-model inference or concurrent jobs. Auto may retry CPU before any PCM is emitted; explicit device never silently falls back; later errors stop. See docs/features/ADAPTIVE_ACCELERATION.md. Existing release and hardware gates preserved.
