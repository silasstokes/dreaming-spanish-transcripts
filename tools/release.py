#!/usr/bin/env python3
"""Builds the store uploads: dist/transcripts-for-dreaming-<version>-chrome.zip (and -firefox.zip).

    python3 tools/release.py            # build the current version
    python3 tools/release.py patch      # bump 0.1.0 -> 0.1.1 first (or: minor, major)

Steps: bump the version (optional), regenerate _locales, run the tests, check the package,
write the zips, and print what changed since the last release tag. It never commits, tags or
uploads; it prints those commands for you to run. See RELEASING.md.
"""

import io
import json
import re
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
NAME = "transcripts-for-dreaming"
# Only these go into the zip. Tests, tools, docs and dotfiles stay out.
INCLUDE = ["manifest.json", "_locales", "icons", "src"]
PLACEHOLDER_GECKO = "@example.com"


def fail(msg):
    sys.exit(f"\n✗ {msg}")


def run(cmd):
    print(f"$ {' '.join(cmd)}", flush=True)
    result = subprocess.run(cmd, cwd=ROOT)
    if result.returncode:
        fail(f"{cmd[0]} failed")


def git(*args):
    r = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True)
    return r.stdout.rstrip() if r.returncode == 0 else ""


def bump(version, part):
    major, minor, patch = (int(x) for x in version.split("."))
    return {
        "major": f"{major + 1}.0.0",
        "minor": f"{major}.{minor + 1}.0",
        "patch": f"{major}.{minor}.{patch + 1}",
    }[part]


def files():
    out = []
    for name in INCLUDE:
        p = ROOT / name
        out += [p] if p.is_file() else sorted(f for f in p.rglob("*") if f.is_file())
    return [f for f in out if not f.name.startswith(".")]


def check(manifest, paths):
    rel = {str(p.relative_to(ROOT)) for p in paths}
    needed = [*manifest["icons"].values(), manifest["action"]["default_popup"], manifest["background"]["service_worker"]]
    for cs in manifest["content_scripts"]:
        needed += cs["js"] + cs.get("css", [])
    missing = [f for f in needed if f not in rel]
    if missing:
        fail(f"manifest points at missing files: {missing}")
    # Store policy: no remotely hosted code. Every script must be inside the package.
    for p in paths:
        if p.suffix in (".html", ".js"):
            text = p.read_text(encoding="utf8")
            if re.search(r"<script[^>]+src=[\"']https?:", text) or re.search(r"\bimport\s*\(\s*[\"']https?:", text) or "eval(" in text:
                fail(f"{p.relative_to(ROOT)} loads or evaluates remote code")
    desc = json.loads((ROOT / "_locales/en/messages.json").read_text())["extDescription"]["message"]
    if len(desc) > 132:
        fail(f"store description is {len(desc)} characters (max 132)")


def write_zip(path, paths, manifest):
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for p in paths:
            arc = str(p.relative_to(ROOT))
            if arc == "manifest.json":
                z.writestr(arc, json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
            else:
                z.write(p, arc)
    return path.stat().st_size


def main():
    sys.stdout.reconfigure(line_buffering=True)
    part = sys.argv[1] if len(sys.argv) > 1 else None
    if part not in (None, "patch", "minor", "major"):
        fail("usage: python3 tools/release.py [patch|minor|major]")

    if git("status", "--porcelain"):
        print("! The working tree has uncommitted changes; the zip will include them.", flush=True)

    manifest_path = ROOT / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    version = manifest["version"]
    last_tag = git("describe", "--tags", "--abbrev=0", "--match", "v*")

    if part:
        version = bump(version, part)
        manifest["version"] = version
        manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
        print(f"Version → {version}")
    elif last_tag == f"v{version}":
        fail(f"v{version} is already tagged as released. Run with patch, minor or major to bump.")

    run([sys.executable, "tools/build_locales.py"])
    run(["node", "--test", *sorted(str(p.relative_to(ROOT)) for p in (ROOT / "tests").glob("*.test.js"))])

    paths = files()
    check(manifest, paths)
    DIST.mkdir(exist_ok=True)

    # Chrome: no Firefox-only keys (Chrome warns about them).
    chrome = {k: v for k, v in manifest.items() if k != "browser_specific_settings"}
    chrome_zip = DIST / f"{NAME}-{version}-chrome.zip"
    size = write_zip(chrome_zip, paths, chrome)
    print(f"\n✓ {chrome_zip.relative_to(ROOT)}  ({size / 1024:.0f} KB, {len(paths)} files)")

    # Firefox: background scripts instead of a service worker, and a real add-on id.
    gecko_id = manifest.get("browser_specific_settings", {}).get("gecko", {}).get("id", "")
    if gecko_id.endswith(PLACEHOLDER_GECKO):
        print("- Firefox zip skipped: set browser_specific_settings.gecko.id in manifest.json first.")
    else:
        firefox = json.loads(json.dumps(manifest))
        firefox["background"] = {"scripts": [manifest["background"]["service_worker"]]}
        ff_zip = DIST / f"{NAME}-{version}-firefox.zip"
        size = write_zip(ff_zip, paths, firefox)
        print(f"✓ {ff_zip.relative_to(ROOT)}  ({size / 1024:.0f} KB)")

    log = git("log", "--pretty=format:  - %s", f"{last_tag}..HEAD" if last_tag else "HEAD")
    print(f"\nChanges since {last_tag or 'the beginning'}:\n{log or '  (none)'}")
    print(f"""
Next:
  1. Upload {chrome_zip.relative_to(ROOT)} at https://chrome.google.com/webstore/devconsole
     (Package → Upload new package), update the listing if features changed (STORE.md), submit.
  2. Commit and tag the release:
       git commit -am "Release {version}"   # if the version was bumped
       git tag v{version} && git push && git push --tags""")


if __name__ == "__main__":
    main()
