import sys
import unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "inference" / "worker"))
from cuda_runtime import choose_device, job_command, optional_command
from errors import WorkerError

class CudaPolicyTests(unittest.TestCase):
    def test_explicit_cuda_never_silently_falls_back(self):
        with self.assertRaises(WorkerError):
            choose_device("cuda", False)
        self.assertEqual(choose_device("cuda", True), ("cuda", False))
        self.assertEqual(choose_device("auto", False), ("cpu", True))
        self.assertEqual(choose_device("cpu", True), ("cpu", False))
    def test_cpu_and_non_roformer_keep_frozen_worker(self):
        with patch("cuda_runtime.optional_command", return_value=["trusted", "main.py"]):
            self.assertIsNone(job_command({"architecture":"mdx-net","device":"cuda"}, True))
            self.assertIsNone(job_command({"architecture":"bs-roformer","device":"cpu"}, True))
            self.assertIsNone(job_command({"architecture":"bs-roformer","device":"auto"}, False))
            self.assertEqual(job_command({"architecture":"melband-roformer","device":"cuda"}, True), ["trusted", "main.py"])
    def test_missing_paths_do_not_execute(self):
        with patch.dict("os.environ", {"LAS_CUDA_PYTHON":"relative.exe", "LAS_CUDA_WORKER_SCRIPT":"main.py"}):
            self.assertIsNone(optional_command())
