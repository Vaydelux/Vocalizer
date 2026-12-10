import sys
import unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "inference" / "worker"))
from mdx_offline import offline_separator_class, validate_metadata
from local_model import MODEL_FILENAME
from errors import WorkerError

class OfflineMDXTests(unittest.TestCase):
    def test_catalog_and_download_methods_cannot_be_invoked(self):
        class Base:
            def download_model_files(self, name): raise AssertionError("network catalog")
            def load_model_data_using_hash(self, path): raise AssertionError("network metadata")
        model = Path("fixture") / MODEL_FILENAME
        record = {"compensate": 1.0, "mdx_dim_f_set": 2048, "mdx_dim_t_set": 8,
                  "mdx_n_fft_scale_set": 6144, "primary_stem": "Instrumental"}
        adapter = offline_separator_class(Base, model, validate_metadata(record))()
        with patch("mdx_offline.require_local_mdx_model", return_value=model):
            self.assertEqual(adapter.download_model_files(MODEL_FILENAME)[1], "MDX")
            self.assertEqual(adapter.load_model_data_using_hash(str(model)), record)
        with self.assertRaises(WorkerError):
            adapter.download_file_if_not_exists("https://example.invalid", "x")
        with self.assertRaises(WorkerError):
            adapter.download_model_files("unapproved.onnx")
        with self.assertRaises(WorkerError):
            validate_metadata({**record, "compensate": float("nan")})
