import io
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "inference" / "worker"))
from roformer_model import RoformerProfile
from roformer_service import _render_windows

class Sink:
    def __init__(self): self.parts = []
    def write(self, data): self.parts.append(data.copy())

class StreamingOverlapTests(unittest.TestCase):
    def test_sample_exact_reconstruction_at_boundaries(self):
        rng = np.random.default_rng(17)
        for frames in (7, 32, 33, 64, 97, 1001):
            for overlap in (1, 2, 3, 8):
                with self.subTest(frames=frames, overlap=overlap):
                    audio = rng.uniform(-0.5, 0.5, (frames, 2)).astype("<f4")
                    profile = RoformerProfile("bs-roformer", 8000, 2, 32, overlap,
                        ("vocals","other"), {}, "vocals")
                    sinks = {stem: Sink() for stem in profile.stems}
                    with patch("roformer_service._model_outputs", side_effect=lambda m,w,p:
                        {"Vocals": w * 0.25, "Instrumental": w * 0.75}):
                        peaks = _render_windows(None, io.BytesIO(audio.tobytes()), frames, profile, sinks, lambda *_: None)
                    for name, gain in (("Vocals",0.25),("Instrumental",0.75)):
                        output = np.concatenate(sinks[name].parts, axis=0)
                        np.testing.assert_allclose(output, audio * gain, atol=1e-7)
                        self.assertAlmostEqual(peaks[name], float(np.max(np.abs(output))), places=6)
                        self.assertLessEqual(max(len(part) for part in sinks[name].parts), 32)
