"""Build-environment inventory for release review, not a license approval or SBOM certification."""
import argparse
import hashlib
import importlib.metadata as metadata
import json
import os
from pathlib import Path

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    python_packages = []
    for dist in metadata.distributions():
        m = dist.metadata
        python_packages.append({"name": m.get("Name"), "version": dist.version,
            "license": m.get("License-Expression") or m.get("License"),
            "licenseClassifiers": [x for x in (m.get_all("Classifier") or []) if x.startswith("License ::")],
            "licenseFiles": [str(x) for x in (dist.files or []) if "license" in str(x).lower() or "notice" in str(x).lower()]})
    js_packages = []
    # Bun uses top-level node_modules plus potentially nested dependency trees.
    # Do not follow directory links; retain the frozen bun.lock as exact graph evidence.
    for directory, subdirs, files in os.walk("node_modules", followlinks=False):
        subdirs[:] = [x for x in subdirs if x not in (".cache", ".bin", ".git")]
        if "package.json" not in files:
            continue
        manifest = Path(directory) / "package.json"
        try:
            m = json.loads(manifest.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if isinstance(m.get("name"), str) and isinstance(m.get("version"), str):
            js_packages.append({"name": m["name"], "version": m["version"], "license": m.get("license"),
                "path": manifest.as_posix()})
    lock = Path("bun.lock")
    report = {"scope":"resolved build environment; includes dev dependencies; not proof of packaged reachability or redistribution rights",
        "commit":os.environ.get("GITHUB_SHA"), "bunLockSha256":hashlib.sha256(lock.read_bytes()).hexdigest(),
        "python":sorted(python_packages,key=lambda x: str(x["name"]).lower()),
        "javascript":sorted(js_packages,key=lambda x:(x["name"],x["version"],x["path"]))}
    if not report["python"] or not report["javascript"]:
        raise RuntimeError("Incomplete build dependency inventory")
    output = Path(args.output)
    output.parent.mkdir(parents=True,exist_ok=True)
    output.write_text(json.dumps(report,indent=2),encoding="utf-8")
    print(f"Recorded {len(python_packages)} Python distributions and {len(js_packages)} JS manifests.")
if __name__ == "__main__":
    main()
