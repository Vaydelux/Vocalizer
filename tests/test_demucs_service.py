"""Demucs worker contract tests without model weights (CI safe)."""
from pathlib import Path
import sys
import tempfile
import types
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "inference" / "worker"))
from demucs_service import FOUR_STEMS, separate_demucs, load_verified_demucs
from errors import WorkerError
from local_model import DEMUCS_FILENAME


class FakeModel:
    samplerate = 44100
    audio_channels = 2
    sources = ("drums", "bass", "other", "vocals")

    def cpu(self):
        return self

    def eval(self):
        return self


def local_model(signature, repo):
    assert signature == "955717e8" and repo.is_dir()
    assert (repo / DEMUCS_FILENAME).read_bytes() == b"fixture weights"
    return FakeModel()


class DemucsServiceTests(unittest.TestCase):
    def test_wrong_stems_rejected(self):
        with self.assertRaises(WorkerError) as exc:
            separate_demucs(DEMUCS_FILENAME, "missing.th", "file.wav", "out",
                            ["Vocals"], "wav", "cpu", "balanced", lambda *_: None)
        self.assertEqual(exc.exception.code, "architecture-unsupported")

    def test_gpu_rejected(self):
        with self.assertRaises(WorkerError) as exc:
            separate_demucs(DEMUCS_FILENAME, "missing.th", "file.wav", "out",
                            list(FOUR_STEMS), "wav", "cuda", "balanced", lambda *_: None)
        self.assertEqual(exc.exception.code, "device-unsupported")

    def test_longer_than_thirty_minutes_is_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / "long.wav"
            source.write_bytes(b"fixture")
            with patch("demucs_service.probe", return_value={
                "streams": [{"codec_type": "audio"}],
                "format": {"duration": "1900"},
            }):
                with self.assertRaises(WorkerError) as exc:
                    separate_demucs(DEMUCS_FILENAME, "missing.th", str(source), folder,
                                    list(FOUR_STEMS), "wav", "cpu", "low-memory", lambda *_: None)
            self.assertEqual(exc.exception.code, "inference-failed")
            self.assertIn("30 minutes", exc.exception.message)

    def test_invalid_audio_metadata_is_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / "invalid.wav"
            source.write_bytes(b"fixture")
            with patch("demucs_service.probe", return_value={
                "streams": [{"codec_type": "video"}], "format": {"duration": "5"},
            }):
                with self.assertRaises(WorkerError) as exc:
                    separate_demucs(DEMUCS_FILENAME, "missing.th", str(source), folder,
                                    list(FOUR_STEMS), "wav", "cpu", "low-memory", lambda *_: None)
            self.assertEqual(exc.exception.code, "inference-failed")

    def test_legacy_deserialization_rejects_unapproved_bytes_before_import(self):
        with tempfile.TemporaryDirectory() as folder:
            checkpoint = Path(folder) / DEMUCS_FILENAME
            checkpoint.write_bytes(b"unapproved checkpoint")
            with self.assertRaises(WorkerError) as caught:
                load_verified_demucs(checkpoint)
            self.assertEqual(caught.exception.code, "model-corrupted")

    def test_legacy_deserialization_uses_exact_approved_bytes(self):
        from hashlib import sha256
        from unittest.mock import Mock
        fixture = b"unit test bytes only"
        torch = types.ModuleType("torch")
        torch.load = Mock(return_value={"test": True})
        demucs = types.ModuleType("demucs")
        states = types.ModuleType("demucs.states")
        states.load_model = Mock(return_value=FakeModel())
        with tempfile.TemporaryDirectory() as folder:
            checkpoint = Path(folder) / DEMUCS_FILENAME
            checkpoint.write_bytes(fixture)
            with patch("demucs_service.DEMUCS_SHA256", sha256(fixture).hexdigest()), patch.dict(sys.modules, {"torch":torch,"demucs":demucs,"demucs.states":states}):
                self.assertIsInstance(load_verified_demucs(checkpoint), FakeModel)
            args, kwargs = torch.load.call_args
            self.assertEqual(args[0].getvalue(), fixture)
            self.assertEqual(kwargs, {"map_location":"cpu","weights_only":False})
            states.load_model.assert_called_once_with({"test": True})

    def test_verified_checkpoint_and_bounded_renderer_contract(self):
        demucs = types.ModuleType("demucs")
        states = types.ModuleType("demucs.states")
        states.load_model = lambda package: FakeModel()
        with tempfile.TemporaryDirectory() as folder:
            input_file = Path(folder) / "input.wav"
            input_file.write_bytes(b"test fixture")
            checkpoint = Path(folder) / DEMUCS_FILENAME
            checkpoint.write_bytes(b"fixture weights")
            output = Path(folder) / "stems"
            output.mkdir()
            result = []
            for stem in FOUR_STEMS:
                target = output / f"{stem}.wav"
                target.write_bytes(b"actual-stem-placeholder")
                result.append({"stem": stem, "path": str(target)})
            with (
                patch.dict(sys.modules, {"demucs": demucs, "demucs.states": states}),
                patch("demucs_service.load_verified_demucs", side_effect=lambda path: local_model("955717e8", path.parent)),
                patch("demucs_service.require_local_demucs_model", return_value=checkpoint),
                patch("demucs_service.probe", return_value={
                    "streams": [{"codec_type": "audio"}],
                    "format": {"duration": "3.0"},
                }),
                patch("demucs_service.render_streaming_stems", return_value=result) as render,
            ):
                stems, model, device, fallback = separate_demucs(
                    DEMUCS_FILENAME, str(checkpoint), str(input_file), str(output),
                    list(FOUR_STEMS), "wav24", "cpu", "balanced", lambda *_: None,
                    mp3_bitrate=128,
                )
            self.assertEqual(stems, result)
            self.assertEqual((model, device, fallback), (DEMUCS_FILENAME, "cpu", False))
            render.assert_called_once()
            kwargs = render.call_args.kwargs
            self.assertEqual(kwargs["input_duration"], 3.0)
            self.assertEqual(kwargs["model"].sources, FakeModel.sources)
            self.assertEqual(kwargs["profile"]["segment"], 7)
            self.assertEqual(kwargs["output_format"], "wav24")
            self.assertEqual(kwargs["chunk_seconds"], 24)
            self.assertEqual(kwargs["mp3_bitrate"], 128)


if __name__ == "__main__":
    unittest.main()
