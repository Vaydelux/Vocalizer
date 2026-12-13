"""Optional DirectML MDX provider. CPU graph partitions are allowed; GPU use must be measured."""
from __future__ import annotations
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from errors import WorkerError
from cuda_runtime import external_launch, optional_command, probe_command

DML = "DmlExecutionProvider"
CPU = "CPUExecutionProvider"

def directml_command():
    return optional_command("LAS_DML_PYTHON", "LAS_DML_WORKER_SCRIPT")

def directml_job_command(request, ready):
    if request.get("architecture") == "mdx-net" and request.get("device") in ("auto", "directml") and ready:
        return directml_command()
    return None

def probe_optional_directml():
    return probe_command(directml_command(), "--probe-directml", "directml")

def session_options(ort, threads, trace_prefix=None):
    options = ort.SessionOptions()
    options.intra_op_num_threads = threads
    options.inter_op_num_threads = 1
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    if trace_prefix is not None:
        options.enable_mem_pattern = False
        options.enable_profiling = True
        options.profile_file_prefix = str(trace_prefix)
    return options

def open_session(ort, source, threads, trace_prefix=None):
    providers = [CPU] if trace_prefix is None else [(DML, {"device_id": "0"}), CPU]
    session = ort.InferenceSession(source, sess_options=session_options(ort, threads, trace_prefix), providers=providers)
    # Disable Python's whole-session fallback, not ORT's per-node CPU partitioning.
    session.disable_fallback()
    expected = CPU if trace_prefix is None else DML
    if not session.get_providers() or session.get_providers()[0] != expected:
        if trace_prefix is not None:
            session.end_profiling()
        raise WorkerError("device-unsupported", f"{expected} did not initialize.")
    return session

def confirm_gpu_nodes(session, trace_root):
    """Only accept actual executed DML kernel events, not advertised provider names."""
    path = Path(session.end_profiling()).resolve()
    root = Path(trace_root).resolve()
    if path.parent != root or not path.is_file():
        raise WorkerError("device-unsupported", "DirectML execution trace missing.")
    try:
        if path.stat().st_size > 32 * 1024 * 1024:
            raise WorkerError("device-unsupported", "DirectML trace exceeded diagnostic limit.")
        events = json.loads(path.read_text(encoding="utf-8"))
        return isinstance(events, list) and any(isinstance(event, dict) and event.get("cat") == "Node"
            and isinstance(event.get("args"), dict) and event["args"].get("provider") == DML for event in events)
    finally:
        path.unlink(missing_ok=True)

def directml_available():
    """Probe a small original MatMul graph on default DXGI adapter, not a user model."""
    if os.name != "nt": return False
    try:
        import numpy as np
        import onnxruntime as ort
        from onnx import helper, TensorProto
        if DML not in ort.get_available_providers(): return False
        shape = [32, 32]
        graph = helper.make_graph([helper.make_node("MatMul", ["a", "b"], ["y"])],
            "vocalizer_probe", [helper.make_tensor_value_info(x, TensorProto.FLOAT, shape) for x in ("a","b")],
            [helper.make_tensor_value_info("y", TensorProto.FLOAT, shape)])
        model = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 13)], ir_version=8)
        with TemporaryDirectory(prefix="vocalizer-dml-probe-") as tmp:
            session = open_session(ort, model.SerializeToString(), 1, Path(tmp) / "probe")
            a = np.ones(shape, dtype=np.float32)
            result = session.run(None, {"a": a, "b": a})[0]
            used_gpu = confirm_gpu_nodes(session, tmp)
            del session
            return bool(used_gpu and result.shape == tuple(shape) and np.allclose(result, 32.0))
    except Exception:
        return False

class HybridMDX:
    """One active model session. Prove GPU nodes on first real window, or use CPU in Auto."""
    def __init__(self, ort, checkpoint, threads, device, trace_root, on_progress):
        self.ort, self.checkpoint, self.threads = ort, checkpoint, threads
        self.trace_root, self.on_progress = trace_root, on_progress
        self.request = device
        self.actual = "cpu"
        self.fallback = device == "auto"
        self.first = True
        self.session = None
        if device in ("auto", "directml") and DML in ort.get_available_providers():
            try:
                self.session = open_session(ort, str(checkpoint), threads, Path(trace_root) / "mdx")
                self.actual = "directml"
                self.fallback = False
            except Exception as exc:
                if device == "directml":
                    raise WorkerError("device-unsupported", f"DirectML initialization failed: {str(exc)[:220]}") from exc
                on_progress(None, "DirectML unavailable; using CPU")
        elif device == "directml":
            raise WorkerError("device-unsupported", "DirectML runtime is unavailable.")
        if self.session is None:
            self.session = open_session(ort, str(checkpoint), threads)

    def get_inputs(self):
        return self.session.get_inputs()

    def run(self, outputs, feeds):
        if self.actual != "directml" or not self.first:
            return self.session.run(outputs, feeds)
        self.first = False
        failure = None
        try:
            result = self.session.run(outputs, feeds)
            if not confirm_gpu_nodes(self.session, self.trace_root):
                failure = "No DirectML nodes executed."
            else:
                self.on_progress(None, "DirectML GPU verified; CPU handles audio and unsupported ops")
                return result
        except Exception as exc:
            failure = str(exc)[:220]
            try: self.session.end_profiling()
            except Exception: pass
        if self.request != "auto":
            raise WorkerError("device-unsupported", f"DirectML execution failed: {failure}")
        # No PCM has been written by the first prediction yet. Release GPU first.
        self.session = None
        self.actual, self.fallback = "cpu", True
        self.on_progress(None, "DirectML first window failed; using CPU")
        self.session = open_session(self.ort, str(self.checkpoint), self.threads)
        return self.session.run(outputs, feeds)
