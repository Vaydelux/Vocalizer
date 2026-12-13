import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch, Mock
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "inference" / "worker"))
from directml_runtime import HybridMDX, confirm_gpu_nodes, directml_job_command, DML, CPU
from errors import WorkerError

class DirectMLPolicyTests(unittest.TestCase):
    def test_dispatch_only_mdx(self):
        with patch("directml_runtime.directml_command", return_value=["trusted"]):
            self.assertEqual(directml_job_command({"architecture":"mdx-net","device":"auto"}, True), ["trusted"])
            for arch, device, ready in [("mdx-net","cpu",True),("bs-roformer","auto",True),("mdx-net","auto",False)]:
                self.assertIsNone(directml_job_command({"architecture":arch,"device":device}, ready))

    def test_actual_kernel_evidence(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "trace.json"
            session = Mock()
            session.end_profiling.return_value = str(path)
            for provider, expected in [(CPU, False), (DML, True)]:
                path.write_text(json.dumps([{"cat":"Node","args":{"provider":provider}}]), encoding="utf-8")
                self.assertEqual(confirm_gpu_nodes(session, tmp), expected)
                self.assertFalse(path.exists())

    def test_auto_falls_back_before_any_audio_commit(self):
        ort = Mock()
        ort.get_available_providers.return_value = [DML, CPU]
        gpu, cpu = Mock(), Mock()
        cpu.run.return_value = ["cpu-result"]
        with patch("directml_runtime.open_session", side_effect=[gpu, cpu]), patch("directml_runtime.confirm_gpu_nodes", return_value=False):
            session = HybridMDX(ort, "model", 2, "auto", ".", lambda *_: None)
            self.assertEqual(session.run(None, {}), ["cpu-result"])
            self.assertEqual((session.actual, session.fallback), ("cpu", True))
    def test_explicit_gpu_never_silently_falls_back(self):
        ort = Mock()
        ort.get_available_providers.return_value = [DML, CPU]
        with patch("directml_runtime.open_session", return_value=Mock()), patch("directml_runtime.confirm_gpu_nodes", return_value=False):
            session = HybridMDX(ort, "model", 2, "directml", ".", lambda *_: None)
            with self.assertRaises(WorkerError):
                session.run(None, {})
    def test_no_gpu_cpu_route(self):
        ort = Mock()
        ort.get_available_providers.return_value = [CPU]
        with patch("directml_runtime.open_session", return_value=Mock()) as open_model:
            session = HybridMDX(ort, "model", 2, "auto", ".", lambda *_: None)
            self.assertEqual((session.actual, session.fallback), ("cpu", True))
            open_model.assert_called_once_with(ort, "model", 2)
