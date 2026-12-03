#!/usr/bin/env python3
"""Write .winslow-manifest: the git blob id of every file in a Winslow release.

The Update Winslow workflow compares a copy's files with this list to tell
which files the owner changed, so an update never overwrites them silently.

    python3 scripts/manifest.py [repo-dir]

Lists tracked files (git ls-files), leaving out the manifest itself and the
files every copy owns: wrangler.toml and .github/workflows/.
"""
import hashlib, os, subprocess, sys

OWN = ("wrangler.toml", ".winslow-manifest", ".winslow-keep")

def blob_id(path):
    data = open(path, "rb").read()
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()

def main():
    root = sys.argv[1] if len(sys.argv) > 1 else "."
    files = subprocess.run(["git", "-C", root, "ls-files", "-z"], check=True, capture_output=True).stdout.decode().split("\0")
    lines = []
    for f in sorted(x for x in files if x):
        if f in OWN or f.startswith(".github/workflows/"):
            continue
        p = os.path.join(root, f)
        if os.path.isfile(p):
            lines.append(f"{blob_id(p)}  {f}")
    with open(os.path.join(root, ".winslow-manifest"), "w") as out:
        out.write("# Winslow release files and their git blob ids. Written by scripts/manifest.py; used by Update Winslow.\n")
        out.write("\n".join(lines) + "\n")
    print(f"wrote .winslow-manifest ({len(lines)} files)")

if __name__ == "__main__":
    main()
