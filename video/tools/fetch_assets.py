#!/usr/bin/env python3
"""Fetch binary assets that are not committed to git.

Currently: video/data/earth_tex.jpg - NASA Blue Marble equirectangular
earth texture (4096x2048), served via the three-globe package CDN.
Run once before rendering:  python3 video/tools/fetch_assets.py
Safe to re-run; skips the download if the file already exists and
looks like a valid JPEG. Use --force to re-download.
"""
import os
import sys
import urllib.request

URLS = [
    "https://cdn.jsdelivr.net/npm/three-globe/example/img/earth-blue-marble.jpg",
    "https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg",
]
DEST = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "earth_tex.jpg")


def looks_like_jpeg(path):
    try:
        with open(path, "rb") as f:
            return f.read(3) == b"\xff\xd8\xff" and os.path.getsize(path) > 100_000
    except OSError:
        return False


def main():
    dest = os.path.normpath(DEST)
    if "--force" not in sys.argv and looks_like_jpeg(dest):
        print(f"already present: {dest}")
        return 0
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    last_err = None
    for url in URLS:
        try:
            print(f"downloading {url}")
            req = urllib.request.Request(url, headers={"User-Agent": "travel-video-fetch-assets"})
            with urllib.request.urlopen(req, timeout=60) as r, open(dest + ".tmp", "wb") as out:
                out.write(r.read())
            if not looks_like_jpeg(dest + ".tmp"):
                raise ValueError("downloaded file is not a valid JPEG")
            os.replace(dest + ".tmp", dest)
            print(f"saved {dest} ({os.path.getsize(dest)} bytes)")
            return 0
        except Exception as e:  # try next mirror
            last_err = e
            print(f"  failed: {e}")
    print(f"ERROR: could not fetch earth texture: {last_err}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
