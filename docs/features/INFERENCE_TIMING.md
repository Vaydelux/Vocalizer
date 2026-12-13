# Inference elapsed time and remaining-window estimate

Status: merged and CPU-qualified in PR #48; main source 49052595172 and Windows 49052595209 passed. GPU timing remains unmeasured.

## Workflow and UI
Import audio, select local model and start an inference job in Splitter or Remover. The inline job and Processing Queue show elapsed time while active, actual completed windows/total (RoFormer and MDX only), and an approximate remaining inference duration after two measured completion intervals (normally three windows). Final encoding/verification is excluded; no finish deadline is promised. Initialization, unknown stages and HTDemucs remain honest indeterminate or actual backend progress without guessed ETA. An unusually long gap hides the estimate and reports waiting for the next window, not a diagnosed hang.

## Implementation
`src/lib/studio/inference-timing.ts` parses only exact trusted engine window messages, uses monotonic timestamps, rejects malformed/invalid counters, and applies a bounded constant-memory exponential average (65% previous, 35% new). Duplicate progress does not reset time. Changed sequence resets the measurement. `store-jobs.ts` attaches ephemeral timing to active inference jobs; no changes to native IPC, journal, cancellation, outputs or network policy. `src/components/studio/inference-job-timing.tsx` refreshes elapsed and ETA once per second while mounted; it cleans its timer on unmount. Inline and queue layouts wrap naturally and retain cancel buttons and accessible progress bars. No fake percentages or telemetry.

## Verification
Run `bun test tests/unit/inference-timing.test.ts`; standard lint, typecheck and Windows installer qualification. Verify a short and a multi-window song, including navigation and cancellation. No measured GPU speed claims.
