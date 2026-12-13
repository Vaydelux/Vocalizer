"use client";

/**
 * Enterprise Multi-Stem Separation Studio (Phase 7)
 *
 * Provides deep-learning audio source separation into 4 stems (Vocals, Drums,
 * Bass, Other) and 2 stems (Vocals, Instrumental) with Demucs v4, BS-RoFormer,
 * and MDX-Net architectures. Automatically routes separated stems into the
 * 32-track DAW mixer and records cryptographic compliance audit trails.
 */

import { useCallback, useEffect, useState } from "react";
import { finishStemRoute, hasRoutedStemJob, markAutoStemAttempt, pendingStemNames, reserveStemRoute, shouldAutoRouteStemJob } from "@/lib/studio/stem-routing";
import {
  Split,
  FileAudio2,
  RefreshCcw,
  SlidersHorizontal,
  FolderOpen,
  LoaderCircle,
  Play,
  CheckCircle2,
  Sliders,
  ShieldCheck,
  Music,
  Disc3,
  Layers,
} from "lucide-react";
import { PageHeader } from "@/components/studio/page-header";
import { EmptyState } from "@/components/studio/empty-state";
import { TrackSelect } from "@/components/studio/track-select";
import { CapabilityBanner } from "@/components/studio/capability-banner";
import { InlineJob } from "@/components/studio/inline-job";
import { ComplianceModal } from "@/components/studio/compliance-modal";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { useTracks } from "@/lib/studio/store-tracks";
import { stemFilenameFromPublishedPath } from "@/lib/studio/native-stem-track";
import { useUi } from "@/lib/studio/store-ui";
import { useSettings } from "@/lib/studio/store-settings";
import { useMixer } from "@/lib/studio/store-mixer";
import { useJobs } from "@/lib/studio/store-jobs";

import { makeInferenceTask } from "@/lib/studio/inference-task";
import { formatTime } from "@/lib/studio/format";
import { native, isNative } from "@/lib/studio/native";
import type { ModelStem, ExportFormat } from "@/lib/studio/types";
import { toast } from "sonner";

interface ModelPreset {
  id: string;
  name: string;
  architecture: "demucs" | "bs-roformer" | "melband-roformer" | "mdx-net";
  defaultStems: ModelStem[];
  description: string;
  defaultFile: string;
}

const MODEL_PRESETS: ModelPreset[] = [
  {
    id: "demucs-v4",
    name: "Demucs v4 (Hybrid HTDemucs 4-Stem)",
    architecture: "demucs",
    defaultStems: ["Vocals", "Drums", "Bass", "Other"],
    description: "Offline four-stem CPU separation using the approved SHA-256-verified HTDemucs v4 checkpoint.",
    defaultFile: "955717e8-8726e21a.th",
  },
  {
    id: "mel-band-roformer-vocals",
    name: "Mel-Band RoFormer — Local Vocals",
    architecture: "melband-roformer",
    defaultStems: ["Vocals", "Instrumental"],
    description: "Use your own paired model.safetensors + config.yaml. CPU processing supports up to 15 minutes / 256 MiB; incompatible model weights fail explicitly.",
    defaultFile: "model.safetensors",
  },
  {
    id: "bs-roformer-vocals",
    name: "BS-RoFormer — Local Vocals",
    architecture: "bs-roformer",
    defaultStems: ["Vocals", "Instrumental"],
    description: "Use your own two-stem model.safetensors and config.yaml, without uploading or downloading checkpoint weights.",
    defaultFile: "model.safetensors",
  },
  {
    id: "bs-roformer-multistem",
    name: "BS-RoFormer — Local 4-Stem",
    architecture: "bs-roformer",
    defaultStems: ["Vocals", "Drums", "Bass", "Other"],
    description: "Four-stem CPU preview; requires a matching multistem YAML and safetensors checkpoint. Very large models may be unsupported.",
    defaultFile: "model.safetensors",
  },
  {
    id: "mel-band-roformer-multistem",
    name: "Mel-Band RoFormer — Local 4-Stem",
    architecture: "melband-roformer",
    defaultStems: ["Vocals", "Drums", "Bass", "Other"],
    description: "For local 4-stem MelBand YAML pairs; checked by the CPU worker before processing.",
    defaultFile: "model.safetensors",
  },
  {
    id: "mdx-net-hq5",
    name: "MDX-Net HQ 5 (Vocal & Instrumental)",
    architecture: "mdx-net",
    defaultStems: ["Vocals", "Instrumental"],
    description: "Checksum-verified two-stem CPU or optional DirectML inference. Speed and quality depend on the local system.",
    defaultFile: "UVR-MDX-NET-Inst_HQ_5.onnx",
  },
];

const ALL_STEMS: ModelStem[] = ["Vocals", "Drums", "Bass", "Other", "Instrumental"];
const ACTIVE_STATES = new Set(["queued", "preparing", "running", "cancelling"]);

export function SplitterView() {
  const preselected = useUi((s) => s.preselectedTrackId);
  const setView = useUi((s) => s.setView);
  const [trackId, setTrackId] = useState<string | null>(preselected);
  const tracks = useTracks((s) => s.tracks);
  const track = tracks.find((t) => t.id === trackId && t.status === "ready" && t.meta);

  const exportFormat = useSettings((s) => s.exportFormat);
  const mp3Bitrate = useSettings((s) => s.mp3Bitrate);
  const jobs = useJobs((s) => s.jobs);
  const enqueue = useJobs((s) => s.enqueue);
  const addLane = useMixer((s) => s.addLane);

  const [selectedPresetId, setSelectedPresetId] = useState<string>("mel-band-roformer-vocals");
  const selectedPreset = MODEL_PRESETS.find((p) => p.id === selectedPresetId) ?? MODEL_PRESETS[0];

  const [selectedStems, setSelectedStems] = useState<ModelStem[]>(selectedPreset.defaultStems);
  const [localModelPath, setLocalModelPath] = useState<string | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);
  const [device, setDevice] = useState<"auto" | "cpu" | "cuda" | "directml">("auto");
  const [profile, setProfile] = useState<"low-memory" | "balanced" | "thorough">("balanced");
  const [autoRouteToMixer, setAutoRouteToMixer] = useState(true);
  const [, refreshRouteStatus] = useState(0);

  const [workerDetected, setWorkerDetected] = useState(false);
  const [cudaDetected, setCudaDetected] = useState(false);
  const [directmlDetected, setDirectmlDetected] = useState(false);
  const directmlAllowed = directmlDetected && selectedPreset.architecture === "mdx-net";
  const cudaAllowed = cudaDetected && (selectedPreset.architecture === "bs-roformer" || selectedPreset.architecture === "melband-roformer");
  const [checkingRuntime, setCheckingRuntime] = useState(true);
  const [revealError, setRevealError] = useState<string | null>(null);
  const [lastJobId, setLastJobId] = useState<string | null>(null);
  const [complianceOpen, setComplianceOpen] = useState(false);

  const activeInference = jobs.find((j) => j.type === "inference" && ACTIVE_STATES.has(j.state));
  const currentJob = lastJobId ? jobs.find((j) => j.id === lastJobId) : undefined;
  const completedStems = [...jobs].reverse().find(
    (j) =>
      j.type === "inference" &&
      j.state === "completed" &&
      j.result?.sourceTrackId === trackId &&
      j.result.stemFiles?.length
  );

  useEffect(() => {
    if (preselected) setTrackId(preselected);
  }, [preselected]);

  // When model preset changes, update default target stems
  const handlePresetChange = (presetId: string) => {
    setSelectedPresetId(presetId);
    const preset = MODEL_PRESETS.find((p) => p.id === presetId);
    if (preset) {
      setSelectedStems(preset.defaultStems);
      setDevice(previous => previous === "cuda" && preset.architecture !== "bs-roformer" && preset.architecture !== "melband-roformer" || previous === "directml" && preset.architecture !== "mdx-net" ? "auto" : previous);
      setLocalModelPath(null);
      setModelError(null);
    }
  };

  const refreshRuntime = useCallback(async () => {
    const api = native();
    if (!api) {
      setWorkerDetected(false);
      setCheckingRuntime(false);
      return;
    }
    setCheckingRuntime(true);
    try {
      const status = await api.inferenceStatus();
      setWorkerDetected(status.workerAvailable);
      setCudaDetected(status.devices.includes("cuda"));
      setDirectmlDetected(status.devices.includes("directml"));
    } catch {
      setWorkerDetected(false);
      setCudaDetected(false);
      setDirectmlDetected(false);
    } finally {
      setCheckingRuntime(false);
    }
  }, []);

  useEffect(() => {
    void refreshRuntime();
    const onFocus = () => { void refreshRuntime(); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshRuntime]);

  async function chooseCustomModel() {
    const api = native();
    if (!api) return;
    setModelError(null);
    try {
      const files = await api.openFiles({
        multiple: false,
        filters: [{ name: "Local Neural Checkpoints", extensions: ["safetensors", "onnx", "th"] }],
      });
      if (!files?.length) return;
      if (files[0].split(/[\\/]/).pop() !== selectedPreset.defaultFile) {
        setModelError(`Expected the approved checkpoint: ${selectedPreset.defaultFile}`);
        return;
      }
      setLocalModelPath(files[0]);
    } catch (err) {
      setModelError(err instanceof Error ? err.message : "Failed to open file picker.");
    }
  }

  function startSeparation() {
    if (!track || !workerDetected || activeInference || (device === "cuda" && !cudaAllowed) || (device === "directml" && !directmlAllowed)) return;

    if (!localModelPath) {
      setModelError("Select the approved local checkpoint. Models are never bundled or downloaded.");
      return;
    }
    const modelPath = localModelPath;

    const id = enqueue(
      "inference",
      `Separate ${track.name} (${selectedStems.join(", ")})`,
      makeInferenceTask({
        track,
        requestedStems: selectedStems,
        preferredModelId: null,
        modelId: selectedPreset.defaultFile,
        architecture: selectedPreset.architecture,
        configPath: selectedPreset.defaultFile === "model.safetensors"
          ? modelPath.replace(/[\\/][^\\/]+$/, (suffix) => suffix[0] + "config.yaml")
          : undefined,
        device,
        outputFormat: exportFormat as ExportFormat,
        mp3Bitrate,
        localModelPath: modelPath,
        profile,
      })
    );
    setLastJobId(id);
    toast.info("Separation job queued", {
      description: `Target stems: ${selectedStems.join(", ")} using ${selectedPreset.name}`,
    });
  }

  // The automatic and manual paths share one idempotent operation.
  const sendStemsToMixer = useCallback(async () => {
    if (!completedStems?.result?.stemFiles || !track) return;
    const jobId = completedStems.id;
    if (!reserveStemRoute(jobId)) return;
    const addedStems: ModelStem[] = [];
    const allStemNames = completedStems.result.stemFiles.map((item) => item.stem);
    try {
      const missing = new Set(pendingStemNames(jobId, allStemNames));
      for (const item of completedStems.result.stemFiles) {
        const stemName = item.stem;
        if (!missing.has(stemName)) continue;
        try {
          if (!isNative()) {
            throw new Error("File-backed stem mixer import requires the native application.");
          }
          const displayName = stemFilenameFromPublishedPath(item.path);
          // Register a verified file-backed source, not a copy of audio bytes.
          const createdId = await useTracks.getState().addNativeStem(jobId, stemName, displayName);
          if (!useMixer.getState().lanes.some((lane) => lane.trackId === createdId)) {
            addLane(createdId);
          }
          if (!useMixer.getState().lanes.some((lane) => lane.trackId === createdId)) {
            throw new Error("Mixer could not accept the new native stem lane.");
          }
          addedStems.push(stemName);
        } catch (error) {
          toast.error(`Could not import ${stemName} into mixer`, {
            description: error instanceof Error ? error.message : "Unexpected mixer import error.",
          });
        }
      }
    } finally {
      finishStemRoute(jobId, addedStems);
      refreshRouteStatus((n) => n + 1);
    }
    const remaining = pendingStemNames(jobId, allStemNames);
    if (remaining.length === 0) {
      toast.success("All separated stems are in the Multi-Track Mixer");
      setView("mixer");
    } else if (addedStems.length > 0) {
      toast.warning(`Imported ${addedStems.length} stem(s); ${remaining.length} need retry`, {
        description: "Use Retry Missing Stems; audio stays on disk and is not copied into renderer memory.",
      });
    } else {
      toast.error("No additional stems could be imported; completed files remain on disk.");
    }
  }, [completedStems, track, addLane, setView]);

  // The checkbox now triggers the latest completed job on its source track.
  // The module-level routing ledger remains valid when this page unmounts.
  useEffect(() => {
    if (shouldAutoRouteStemJob(autoRouteToMixer, lastJobId, trackId, completedStems) &&
        completedStems && markAutoStemAttempt(completedStems.id)) {
      void sendStemsToMixer();
    }
  }, [autoRouteToMixer, lastJobId, trackId, completedStems, sendStemsToMixer]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Stem Splitter"
        description="Offline MDX-Net, HTDemucs or local RoFormer safetensors with their paired configurations; no model downloads."
        actions={
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void refreshRuntime()}
              disabled={checkingRuntime || !isNative()}
              aria-label="Refresh inference worker status"
            >
              <RefreshCcw className={checkingRuntime ? "h-4 w-4 animate-spin" : "h-4 w-4"} aria-hidden />
              Check runtime
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10"
              onClick={() => setComplianceOpen(true)}
            >
              <ShieldCheck className="h-4 w-4" />
              Compliance
            </Button>
          </div>
        }
      />

      {/* Runtimes & device badges */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span
          className={`inline-flex items-center rounded-full border px-2.5 py-1 ${
            workerDetected
              ? "border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
              : "border-border text-muted-foreground"
          }`}
        >
          {checkingRuntime ? "Checking inference runtime…" : workerDetected ? "Python inference worker detected" : "Inference worker unavailable"}
        </span>
        <span className="rounded-full border border-border px-2.5 py-1 text-muted-foreground">
          MDX CPU / DirectML · RoFormer CPU / CUDA · Demucs CPU
        </span>
        <span className="rounded-full border border-border px-2.5 py-1 text-muted-foreground">
          Hardware: CPU{cudaDetected ? " + CUDA" : ""}{directmlDetected ? " + DirectML" : ""}
        </span>
      </div>

      <CapabilityBanner
        tone={workerDetected ? "info" : "unavailable"}
        title={workerDetected ? "AI Neural Splitter Ready" : "Separation requires the packaged desktop worker"}
      >
        Neural stem separation runs 100% locally on your machine without cloud uploads. Select target stems,
        quality profile, and processing device. Completed stems can be routed directly to the Multi-Track DAW Mixer.
      </CapabilityBanner>

      {!track ? (
        <div className="space-y-3">
          <EmptyState
            icon={Split}
            title="Select audio to separate into stems"
            description="Choose imported audio from your library to begin 4-stem or 2-stem isolation."
          />
          <div className="mx-auto max-w-xl">
            <TrackSelect value={trackId} onChange={setTrackId} ariaLabel="Track to split" />
          </div>
        </div>
      ) : (
        <>
          <div className="max-w-2xl space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">Source track</label>
            <TrackSelect value={trackId} onChange={setTrackId} ariaLabel="Track to split" />
            <p className="text-xs text-muted-foreground">
              {formatTime(track.meta!.duration)} · {track.meta!.sampleRate ?? "?"} Hz · {track.meta!.channels ?? "?"} channels
            </p>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Left Card: Model & Target Stems */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Disc3 className="h-4 w-4 text-primary" /> Model Architecture & Target Stems
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Model preset selector */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Separation Model</Label>
                  <Select value={selectedPresetId} onValueChange={handlePresetChange}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="Select model architecture" />
                    </SelectTrigger>
                    <SelectContent>
                      {MODEL_PRESETS.map((preset) => (
                        <SelectItem key={preset.id} value={preset.id}  className="text-xs">
                          {preset.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    {selectedPreset.description}
                  </p>
                </div>

                {/* Target Stem Checkboxes */}
                <div className="space-y-2 pt-2 border-t border-border">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-medium">Target Stems to Extract</Label>
                    <div className="flex gap-1.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 text-[10px] px-1.5"
                        onClick={() => setSelectedStems(["Vocals", "Drums", "Bass", "Other"])}
                        disabled={selectedPreset.architecture !== "demucs"}
                      >
                        All 4
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 text-[10px] px-1.5"
                        onClick={() => setSelectedStems(["Vocals", "Instrumental"])}
                        disabled={selectedPreset.architecture !== "mdx-net"}
                      >
                        Vocal+Inst
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 text-[10px] px-1.5"
                        onClick={() => setSelectedStems(["Vocals", "Instrumental"])}
                        disabled
                      >
                        Rhythm (planned)
                      </Button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {ALL_STEMS.filter((stem) => selectedPreset.defaultStems.includes(stem)).map((stem) => {
                      const checked = selectedStems.includes(stem);
                      return (
                        <label
                          key={stem}
                          className={`flex items-center gap-2 p-2 rounded-md border text-xs cursor-pointer transition-colors ${
                            checked
                              ? "border-primary/50 bg-primary/10 text-foreground font-medium"
                              : "border-border/60 hover:bg-muted/40 text-muted-foreground"
                          }`}
                        >
                          <Checkbox
                            disabled
                            checked={checked}

                          />
                          <span>{stem}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Custom Checkpoint Picker */}
                <div className="space-y-1.5 pt-2 border-t border-border">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-medium">Verified Local Checkpoint (Required)</Label>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-6 text-[11px] gap-1"
                      onClick={() => void chooseCustomModel()}
                      disabled={!isNative()}
                    >
                      <FolderOpen className="h-3 w-3" />
                      Browse
                    </Button>
                  </div>
                  {localModelPath ? (
                    <div className="p-2 rounded bg-muted/40 border border-border text-[11px] font-mono truncate text-foreground">
                      {localModelPath.split(/[\\/]/).pop()}
                    </div>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">
                      No model is bundled. Select <code className="text-[10px]">{selectedPreset.defaultFile}</code> from local storage.
                    </p>
                  )}
                  {modelError && <p className="text-xs text-destructive">{modelError}</p>}
                </div>
              </CardContent>
            </Card>

            {/* Right Card: Processing Hardware, DAW Integration & Execution */}
            <Card className="flex flex-col">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <SlidersHorizontal className="h-4 w-4 text-primary" /> Hardware & DAW Workflow
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 flex-1 flex flex-col justify-between">
                <div className="space-y-3">
                  {/* Device selector */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs font-medium">Inference Device</Label>
                      <Select value={device} onValueChange={(v: "auto" | "cpu" | "cuda" | "directml") => setDevice(v)}>
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="auto" className="text-xs">Auto (compatible GPU + CPU fallback)</SelectItem>
                          <SelectItem value="cpu" className="text-xs">CPU Only</SelectItem>
                          <SelectItem value="cuda" disabled={!cudaAllowed} className="text-xs">{cudaAllowed ? "CUDA GPU (experimental)" : "CUDA GPU (unavailable)"}</SelectItem>
                          <SelectItem value="directml" disabled={!directmlAllowed} className="text-xs">{directmlAllowed ? "DirectML GPU + CPU (experimental)" : "DirectML (unavailable for this model)"}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-medium">Quality Profile</Label>
                      <Select value={profile} onValueChange={(v: "low-memory" | "balanced" | "thorough") => setProfile(v)}>
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="low-memory" className="text-xs">Low Memory</SelectItem>
                          <SelectItem value="balanced" className="text-xs">Balanced (Recommended)</SelectItem>
                          <SelectItem value="thorough" className="text-xs">Thorough (More Overlap)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {/* Auto-route to mixer toggle */}
                  <label className="flex items-center gap-2.5 p-2.5 rounded-lg border border-border/80 bg-card/40 cursor-pointer">
                    <Checkbox
                      checked={autoRouteToMixer}
                      onCheckedChange={(c) => setAutoRouteToMixer(Boolean(c))}
                    />
                    <div className="text-xs">
                      <div className="font-medium text-foreground flex items-center gap-1.5">
                        <Sliders className="h-3.5 w-3.5 text-primary" />
                        Auto-route to Multi-Track Mixer
                      </div>
                      <div className="text-[11px] text-muted-foreground mt-0.5">
                        Automatically register verified, disk-backed stems with volume, pan and DSP controls.
                      </div>
                    </div>
                  </label>

                  {/* Completed stems summary if available */}
                  {completedStems?.result?.stemFiles && (
                    <div className="space-y-2 pt-2 border-t border-border">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {completedStems.result.stemFiles.length} Stems Generated
                        </span>
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-6 text-[10px] gap-1"
                            onClick={() => void sendStemsToMixer()}
                            disabled={hasRoutedStemJob(completedStems.id, completedStems.result.stemFiles.map((item) => item.stem))}
                          >
                            <SlidersHorizontal className="h-3 w-3" />
                            {hasRoutedStemJob(completedStems.id, completedStems.result.stemFiles.map((item) => item.stem))
                               ? "Already in Mixer"
                               : pendingStemNames(completedStems.id, completedStems.result.stemFiles.map((item) => item.stem)).length < completedStems.result.stemFiles.length
                                 ? "Retry Missing Stems" : "Send to Mixer"}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-6 text-[10px] gap-1 text-emerald-400 border-emerald-500/30"
                            onClick={() => setComplianceOpen(true)}
                          >
                            <ShieldCheck className="h-3 w-3" />
                            Audit history
                          </Button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        {completedStems.result.stemFiles.map((s) => (
                          <div
                            key={s.stem}
                            className="p-2 rounded border border-border/80 bg-muted/20 text-xs flex items-center justify-between"
                          >
                            <span className="font-medium truncate">{s.stem}</span>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-5 px-1.5 text-[10px]"
                              onClick={async () => {
                                try {
                                  await native()?.revealInferenceStem({ jobId: completedStems.id, stem: s.stem });
                                } catch (e) {
                                  setRevealError(e instanceof Error ? e.message : "Cannot open folder");
                                }
                              }}
                            >
                              Folder
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {revealError && <p className="text-xs text-destructive">{revealError}</p>}
                </div>

                {/* Primary Action Button */}
                <div className="pt-3">
                  <Button
                    type="button"
                    className="w-full h-10 gap-2 font-medium"
                    onClick={startSeparation}
                    disabled={!workerDetected || (device === "cuda" && !cudaAllowed) || (device === "directml" && !directmlAllowed) || Boolean(activeInference) || checkingRuntime || selectedStems.length !== selectedPreset.defaultStems.length || !localModelPath}
                  >
                    {activeInference ? (
                      <>
                        <LoaderCircle className="h-4 w-4 animate-spin" />
                        Inference in progress…
                      </>
                    ) : (
                      <>
                        <Split className="h-4 w-4" />
                        Start Multi-Stem Separation ({selectedStems.length} Stems)
                      </>
                    )}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Current Job Progress Indicator */}
          {currentJob && (
            <section aria-label="Current separation job" className="space-y-2 mt-4">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <LoaderCircle className="h-4 w-4 animate-spin text-primary" /> Processing Neural Stems
              </h2>
              <InlineJob jobId={currentJob.id} />
            </section>
          )}
        </>
      )}

      {/* Compliance & Audit Modal */}
      <ComplianceModal
        open={complianceOpen}
        onOpenChange={setComplianceOpen}
      />
    </div>
  );
}
