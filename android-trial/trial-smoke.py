"""Interact with the installed trial on a fresh CI emulator only."""
import re
import subprocess
import time
import xml.etree.ElementTree as ET


def adb(*args):
    return subprocess.check_output(["adb", *args], timeout=30)


def find(label, shot):
    for _ in range(12):
        time.sleep(1)
        try:
            result = adb("shell", "uiautomator", "dump", "/sdcard/offstudio.xml")
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
            continue
        if b"dumped" not in result:
            continue
        xml = adb("exec-out", "cat", "/sdcard/offstudio.xml")
        with open(shot, "wb") as output:
            output.write(adb("exec-out", "screencap", "-p"))
        if not xml.startswith(b"<?xml"):
            continue
        root = ET.fromstring(xml)
        print("UI", [n.get("text", "")[:24] for n in root.iter("node") if n.get("text")][:40])
        # The stock launcher can stall during first boot on a busy CI host.
        # Only dismiss the two stock launcher dialogs, never an app ANR.
        if any(n.get("text") in ("Pixel Launcher isn't responding", "Quickstep isn't responding") for n in root.iter("node")):
            dismiss = next(n for n in root.iter("node") if n.get("text") == "Close app")
            tap(list(map(int, re.findall(r"\d+", dismiss.get("bounds")))))
            continue
        for node in root.iter("node"):
            values = [node.get(k, "").strip() for k in ("text", "content-desc")]
            if label == "ルート" and node.get("clickable") != "true":
                continue
            if (label in values or any(v.startswith(label + ", ") for v in values)
                    or (label == "辞典" and any(v.endswith(label) for v in values))
                    or (label == "構成音：レ" and any(v.startswith(label) for v in values))):
                bounds = list(map(int, re.findall(r"\d+", node.get("bounds"))))
                if (bounds[2] > bounds[0] and bounds[3] > bounds[1]):
                    return bounds
    raise RuntimeError("Expected offstudio control not visible: " + label)


def tap(bounds):
    x, y, right, bottom = bounds
    adb("shell", "input", "tap", str((x+right)//2), str((y+bottom)//2))


time.sleep(10)
tap(find("辞典", "home.png"))
find("構成音：ド・ミ・ソ", "dictionary.png")
tap(find("ルート", "dictionary.png"))
tap(find("D", "picker.png"))
find("構成音：レ", "changed.png")
find("▶ コードを聴く", "changed.png")
adb("shell", "input", "keyevent", "4")
tap(find("設定", "home.png"))
find("ドレミ表記", "settings.png")
