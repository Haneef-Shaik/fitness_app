#!/usr/bin/env python3
"""Records the demo takes from the emulator running the demo build, signed in as a demo account.

    python3 record.py member|owner OUT_DIR [take ...]

Taps are positions on a 1080 x 2400 screen (the fitlog-test emulator), so takes replay with even timing.
Run scripts/demo/seed.mjs first: some takes write data (a workout, a meal).
"""
import os
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

ADB = [os.environ.get("ADB", "adb"), "-s", os.environ.get("DEMO_SERIAL", "emulator-5554")]
PACKAGE = "com.fitlog.app.journeys"


def adb(*args):
    return subprocess.run(ADB + list(args), capture_output=True, check=False).stdout


def tap(x, y, pause=1.5):
    adb("shell", "input", "tap", str(x), str(y))
    time.sleep(pause)


def swipe(y_from, y_to, millis=900, pause=1.2):
    adb("shell", "input", "swipe", "540", str(y_from), "540", str(y_to), str(millis))
    time.sleep(pause)


def wait(seconds):
    time.sleep(seconds)


def type_text(value, pause=1.0):
    for word in re.split(r"( )", value):
        if word:
            adb("shell", "input", "text", "%s" if word == " " else word)
    time.sleep(pause)


def find(label, last=False):
    """The centre of the node with this text, or None when the screen never goes idle."""
    adb("shell", "rm", "-f", "/sdcard/ui.xml")
    adb("shell", "uiautomator", "dump", "/sdcard/ui.xml")
    raw = adb("shell", "cat", "/sdcard/ui.xml").decode("utf8", "replace")
    if not raw.startswith("<?xml"):
        return None
    hits = []
    for node in ET.fromstring(raw).iter("node"):
        text = node.get("text") or node.get("content-desc") or ""
        if text.lower().startswith(label.lower()):
            x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.get("bounds")))
            hits.append(((x1 + x2) // 2, (y1 + y2) // 2))
    if not hits:
        return None
    return hits[-1] if last else hits[0]


def press(label, pause=1.5, last=False):
    at = find(label, last)
    if at is None:
        sys.exit(f"not on screen: {label}")
    tap(*at, pause=pause)


def owner_calls():
    wait(1.8)
    press("Drifting", pause=3.0)
    swipe(1800, 1000, 1100, 1.8)


owner_calls.path = "calls"


def relaunch():
    """Cold starts the app, so a take opens on Today whatever the last one left on screen."""
    adb("shell", "am", "force-stop", PACKAGE)
    adb("shell", "monkey", "-p", PACKAGE, "-c", "android.intent.category.LAUNCHER", "1")
    time.sleep(7.0)


def link(path, pause=3.0):
    adb("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", f"'fitlog://{path}'", PACKAGE)
    time.sleep(pause)


# Tab bar positions.
TODAY, TRAIN, FOOD, PROGRESS, GYM = [(x, 2230) for x in (108, 323, 538, 755, 971)]
BOTTOM_BUTTON = (540, 2168)


def today():
    wait(2.0)
    swipe(1800, 800, 1100, 1.8)
    swipe(800, 1800, 900, 1.5)


def logger():
    wait(0.8)
    tap(540, 860, 3.0)  # Start workout
    tap(870, 1545, 1.2)  # one more rep
    tap(*BOTTOM_BUTTON, pause=4.0)  # Log set: a personal record
    tap(*BOTTOM_BUTTON, pause=4.5)  # Keep going: the rest ring
    tap(792, 1803, 2.0)  # +15 s
    tap(*BOTTOM_BUTTON, pause=2.0)  # End rest
    tap(*BOTTOM_BUTTON, pause=3.0)  # Log set 2
    tap(*BOTTOM_BUTTON, pause=2.0)  # End rest


def summary():
    for _ in range(3):
        swipe(1900, 500, 600, 0.8)
    # The elapsed clock keeps the screen from ever going idle, so these two are positions too.
    tap(540, 1905, 1.8)  # Finish workout
    tap(540, 2068, 4.5)  # Confirm, in the bottom sheet
    swipe(1800, 800, 1100, 2.0)
    swipe(1800, 800, 1100, 2.0)


def food():
    tap(*FOOD, pause=2.5)
    swipe(1800, 700, 1100, 2.0)
    swipe(700, 1800, 900, 1.5)


def body():
    tap(*PROGRESS, pause=3.0)
    press("Body", pause=2.0)
    press("Body weight", pause=3.0)  # the trend chart
    swipe(1800, 1000, 1100, 2.5)


def progress():
    tap(*PROGRESS, pause=3.0)
    swipe(1800, 900, 1000, 2.0)
    swipe(900, 1800, 800, 1.2)
    press("Strength", pause=2.5)
    press("Analytics", pause=3.0)
    swipe(1800, 800, 1100, 2.5)


def gym_member():
    tap(*GYM, pause=2.5)
    press("Open my gym card", pause=3.5)
    swipe(1800, 900, 1000, 2.0)


def owner_screen(path, back=False):
    def take():
        wait(1.8)
        swipe(1800, 900, 1100, 1.8)
        if back:
            swipe(900, 1800, 900, 1.5)

    take.path = path
    return take


MEMBER = {
    "today": today,
    "logger": logger,
    "summary": summary,
    "food": food,
    "body": body,
    "progress": progress,
    "gymcard": gym_member,
}
# The summary carries on from the logger; every other member take starts from a cold start.
CONTINUES = {"summary"}
OWNER = {
    "owner-today": owner_screen("today", back=True),
    **{f"owner-{name}": owner_screen(name) for name in ("members", "visits", "money", "reports", "more")},
    "owner-calls": owner_calls,
}


def record(name, take, out_dir):
    remote = f"/sdcard/{name}.mp4"
    recorder = subprocess.Popen(ADB + ["shell", "screenrecord", "--bit-rate", "12000000", remote])
    time.sleep(1.0)
    try:
        take()
    finally:
        adb("shell", "pkill", "-INT", "screenrecord")
        recorder.wait(timeout=20)
    time.sleep(1.0)
    adb("pull", remote, os.path.join(out_dir, f"{name}.mp4"))
    adb("shell", "rm", "-f", remote)
    print("recorded", name)


def main():
    if len(sys.argv) < 3 or sys.argv[1] not in ("member", "owner"):
        sys.exit(__doc__)
    takes = MEMBER if sys.argv[1] == "member" else OWNER
    out_dir = sys.argv[2]
    os.makedirs(out_dir, exist_ok=True)
    gym = os.environ.get("DEMO_GYM_ID")
    for name in sys.argv[3:] or list(takes):
        take = takes[name]
        if hasattr(take, "path"):
            if not gym:
                sys.exit("set DEMO_GYM_ID to the gym id seed.mjs wrote")
            link(f"gym/{gym}/{take.path}")
        elif name not in CONTINUES:
            relaunch()
        record(name, take, out_dir)


if __name__ == "__main__":
    main()
