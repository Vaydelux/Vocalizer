"""Extract only the exact checkpoint's factual parameters from pinned UVR data."""
import argparse
import json
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "inference" / "worker"))
from local_model import MODEL_FILENAME, MODEL_SHA256, require_local_mdx_model
from mdx_offline import UPSTREAM_REV, uvr_key, validate_metadata

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--model", required=True, type=Path)
    p.add_argument("--catalog", required=True, type=Path)
    p.add_argument("--output", required=True, type=Path)
    args = p.parse_args()
    checkpoint = require_local_mdx_model(MODEL_FILENAME, str(args.model.resolve()))
    if args.catalog.stat().st_size > 2 * 1024 * 1024:
        raise RuntimeError("Unexpectedly large metadata catalog")
    catalog = json.loads(args.catalog.read_text(encoding="utf-8"))
    key = uvr_key(checkpoint)
    if key not in catalog:
        raise RuntimeError("Pinned UVR catalog lacks the approved checkpoint's parameters")
    params = validate_metadata(catalog[key])
    data = {"sha256": MODEL_SHA256, "uvrKey": key, "upstreamRevision": UPSTREAM_REV,
            "source": f"https://github.com/TRvlvr/application_data/blob/{UPSTREAM_REV}/mdx_model_data/model_data_new.json",
            "parameters": params}
    args.output.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    print("Prepared exact-hash MDX parameters:", json.dumps(params), flush=True)

if __name__ == "__main__":
    main()
