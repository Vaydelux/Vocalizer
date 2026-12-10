"""Convert the exact build inventory into audit inputs; do not resolve newer versions."""
import json
import re
import sys
from pathlib import Path
report = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
items = {}
for package in report["python"]:
    name, version = package["name"], package["version"]
    if not re.fullmatch(r"[A-Za-z0-9_.-]+", name) or not re.fullmatch(r"[A-Za-z0-9_.+!-]+", version):
        raise RuntimeError("Invalid dependency name/version in inventory")
    # PyPI advisory lookup uses the public version, including for the CPU wheel.
    items[name.lower().replace("_", "-")] = version.split("+", 1)[0]
Path(sys.argv[2]).write_text("".join(f"{name}=={version}\n" for name, version in sorted(items.items())), encoding="utf-8")
