/**
 * Local model-file import inspection — safe, real, and never executes anything.
 *
 * Flow: detect format → identify a plausible architecture (recognition only) →
 * optionally compute a bounded SHA-256 via SubtleCrypto → associate nearby config files
 * → match registered adapters by format/architecture → report an honest
 * compatibility verdict. Recognition alone does not validate execution in
 * the separate native Splitter or Remover workflow.
 */

import { adaptersForFile, detectFormat, identifyArchitecture, isConfigFile } from "./registry";
import type { ModelArchitecture, ModelFormat, ModelInspectionResult } from "./types";

// WebCrypto digest requires a contiguous ArrayBuffer, not a streaming input.
export const MAX_INSPECTION_HASH_BYTES = 64 * 1024 * 1024;
/** Hash only bounded-size files; never allocate multi-GB checkpoints in the renderer. */
export async function hashFileSha256(file: File): Promise<string | null> {
  if (file.size > MAX_INSPECTION_HASH_BYTES || typeof crypto === "undefined" || !crypto.subtle) return null;
  try {
    const buf = await file.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return null;
  }
}

/** Inspect a primary model file plus optional associated config files. */
export async function inspectModelFiles(
  primary: File,
  associated: File[] = []
): Promise<ModelInspectionResult> {
  const issues: string[] = [];
  const format: ModelFormat | null = detectFormat(primary.name);
  if (!format) {
    issues.push(
      `Unrecognized file extension: "${primary.name}". Recognized: .onnx, .pth, .pt, .ckpt, .safetensors.`
    );
  }
  const detectedArchitecture: ModelArchitecture | null = format ? identifyArchitecture(format) : null;
  const sha256 = await hashFileSha256(primary);
  if (!sha256) {
    issues.push(primary.size > MAX_INSPECTION_HASH_BYTES
      ? "SHA-256 skipped: model exceeds the 64 MiB safe renderer inspection limit. For a full digest, use Windows PowerShell Get-FileHash -Algorithm SHA256 on the original file. This does not prevent selecting it in Splitter."
      : "SHA-256 unavailable in this inspection; use PowerShell Get-FileHash -Algorithm SHA256 if needed.");
  }

  const associatedConfigs = associated
    .filter((f) => isConfigFile(f.name))
    .map((f) => f.name);

  const compatibleAdapterIds = adaptersForFile(format);

  // Recognition is not model validation or execution readiness.
  let verdict: string;
  if (!format) {
    verdict = "File not recognized as a model weight. Nothing to import.";
  } else if (compatibleAdapterIds.length === 0) {
    verdict = "Model file recognized. No compatible inference adapter is currently available.";
  } else {
    verdict = `Model file recognized (${format}, plausible architecture: ${detectedArchitecture ?? "unknown"}). ${compatibleAdapterIds.length} metadata adapter(s) declare this format. Compatibility is not established by inspection. ${format === ".safetensors" ? "For local RoFormer models, open Stem Splitter and select model.safetensors with sibling config.yaml." : format === ".onnx" ? "For the verified MDX model, open Remover or Splitter." : "Only supported checkpoints can be selected in the processing tools."}`;
  }

  return {
    ok: !!format,
    fileName: primary.name,
    format,
    detectedArchitecture,
    sizeBytes: primary.size,
    sha256,
    associatedConfigs,
    compatibleAdapterIds,
    verdict,
    issues,
  };
}
