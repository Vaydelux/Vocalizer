"""Validate advisory evidence, preserving findings without approving a release."""
import json
import sys
from pathlib import Path

root = Path(sys.argv[1])
status = json.loads((root / "audit-status.json").read_text(encoding="utf-8-sig"))
summary = {"publicReleaseApproved": False, "scope": "build inventory, not full packaged SBOM"}
try:
    py = json.loads((root / "python-advisories.json").read_text(encoding="utf-8-sig"))
    js = json.loads((root / "javascript-advisories.json").read_text(encoding="utf-8-sig"))
    if not isinstance(py, dict) or not isinstance(py.get("dependencies"), list):
        raise ValueError("Invalid Python advisory report")
    if not isinstance(js, (dict, list)):
        raise ValueError("Invalid JavaScript advisory report")
    dependencies = py["dependencies"]
    findings = [{"name": dep.get("name"), "version": dep.get("version"),
                 "advisories": dep.get("vulns", [])}
                for dep in dependencies if dep.get("vulns")]
    skipped = [{"name": dep.get("name"), "reason": dep.get("skip_reason")}
               for dep in dependencies if dep.get("skip_reason")]
    summary.update({"pythonFindings": findings, "pythonSkipped": skipped,
                    "pythonExit": status["pythonExit"], "javascriptExit": status["javascriptExit"]})
    if status["pythonExit"] not in (0, 1) or status["javascriptExit"] not in (0, 1):
        raise ValueError("Unexpected scanner exit code")
    if status["pythonExit"] == 1 and not findings:
        raise ValueError("Python scanner failed without advisory findings")
    if not dependencies:
        raise ValueError("Empty Python dependency report")
    summary["evidenceStatus"] = "review-required" if findings or skipped or status["javascriptExit"] else "no-findings-reported"
    print(json.dumps(summary, indent=2))
except (OSError, ValueError, TypeError, KeyError) as exc:
    summary["evidenceStatus"] = "scanner-error"
    summary["error"] = str(exc)
    (root / "advisory-summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    raise
(root / "advisory-summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
