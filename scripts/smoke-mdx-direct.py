"""Separate frozen-job execution from parent stdio qualification."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile
p = argparse.ArgumentParser()
p.add_argument("--exe", required=True)
p.add_argument("--model", required=True)
p.add_argument("--input", required=True)
a = p.parse_args()
with tempfile.TemporaryDirectory(prefix="vocalizer-mdx-direct-") as tmp:
    root = Path(tmp)
    job = root / "job.json"
    output = root / "output"
    job.write_text(json.dumps({"requestId":"mdx-direct","modelId":"UVR-MDX-NET-Inst_HQ_5.onnx",
        "modelPath":str(Path(a.model).resolve()),"architecture":"mdx-net","inputPath":str(Path(a.input).resolve()),
        "outputDir":str(output),"requestedStems":["Vocals","Instrumental"],"outputFormat":"wav24","device":"cpu",
        "profile":"balanced"}),encoding="utf-8")
    run = subprocess.run([str(Path(a.exe).resolve()),"--job",str(job)],stdin=subprocess.DEVNULL,
                         stdout=subprocess.PIPE,stderr=None,text=True,timeout=180)
    print(run.stdout,flush=True)
    messages = [json.loads(line) for line in run.stdout.splitlines() if line.strip()]
    results = [m for m in messages if m.get("type") == "result"]
    if run.returncode or len(results)!=1 or any(m.get("type")=="error" for m in messages):
        raise RuntimeError("Direct frozen MDX qualification failed")
    stems = results[0]["stems"]
    if {s["stem"] for s in stems}!={"Vocals","Instrumental"} or any(not Path(s["path"]).is_file() for s in stems):
        raise RuntimeError("Missing MDX outputs")
    print("PASS: direct frozen MDX job",flush=True)
