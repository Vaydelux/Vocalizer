# Vocalizer — engineering directive

Follow the existing Windows-first offline audio studio architecture. Next.js/React static renderer, sandboxed Electron preload, typed IPC, FFmpeg/FFprobe, isolated Python CPU inference. Authoritative release gates: docs/INITIAL_RELEASE.md and docs/WINDOWS_ACCEPTANCE.md. Preserve existing functionality, batch real fixes, avoid speculative redesign and redundant validation.

## Non-negotiable
- Main is the release integration branch. Never publish a production release from a PR or unverified build. CI may stage a draft only.
- Never bundle weights without exact redistribution permission and hash verification; local model import is not proof of redistribution rights. No automatic downloads, fabricated stems or unsupported GPU claims.
- Keep sandbox/context isolation, sender authorization, no-overwrite output publication, bounded buffers, cancellation and private scratch cleanup intact.
- Require source checks and packaged Windows smoke/inference qualification on the actual candidate; do not mark skipped tests passed. Use real clean Windows hardware for microphone/audio/offline acceptance.
- Preserve user audio and project files; do not rewrite history or delete branches without checking unique work.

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
