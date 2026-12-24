#!/usr/bin/env python3
"""Renders every video in storyboards.py (or the named ones) to artifacts/videos, with its music and a frame sheet.

    python3 build.py [name ...]

Needs macOS with the Swift toolchain, numpy, and the raw takes record.py wrote to artifacts/videos/raw.
"""
import json
import subprocess
import sys
from pathlib import Path

from storyboards import VIDEOS

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
OUT = REPO / "artifacts" / "videos"
FONTS = REPO / "node_modules" / "@expo-google-fonts" / "google-sans-flex"


def run(*command):
    subprocess.run([str(part) for part in command], check=True)


def compiled(name):
    source, binary = HERE / f"{name}.swift", OUT / "bin" / name
    if not binary.exists() or binary.stat().st_mtime < source.stat().st_mtime:
        binary.parent.mkdir(parents=True, exist_ok=True)
        run("swiftc", "-O", "-suppress-warnings", source, "-o", binary)
    return binary


def main():
    wanted = sys.argv[1:] or list(VIDEOS)
    render, inspect = compiled("render"), compiled("inspect")
    for folder in ("boards", "music", "check"):
        (OUT / folder).mkdir(parents=True, exist_ok=True)
    for name in wanted:
        (width, height), scenes = VIDEOS[name]
        wav = OUT / "music" / f"{name}.wav"
        run(sys.executable, HERE / "music.py", sum(s["duration"] for s in scenes), wav)
        run("afconvert", "-f", "m4af", "-d", "aac", "-b", "160000", wav, wav.with_suffix(".m4a"))
        wav.unlink()
        board = OUT / "boards" / f"{name}.json"
        fonts = [str(FONTS / f"{w}/GoogleSansFlex_{w}.ttf") for w in ("400Regular", "700Bold")]
        board.write_text(
            json.dumps(
                {
                    "width": width,
                    "height": height,
                    "fps": 30,
                    "fonts": fonts,
                    "music": f"../music/{name}.m4a",
                    "scenes": scenes,
                },
                ensure_ascii=False,
                indent=1,
            )
        )
        video = OUT / f"{name}.mp4"
        run(render, board, video)
        run(inspect, video, OUT / "check" / f"{name}.png", "24")


if __name__ == "__main__":
    main()
