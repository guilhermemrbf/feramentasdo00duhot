"""Local USB display and input for authorized Android devices."""

import asyncio
from contextlib import suppress
import io
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import time
import sys

from PIL import Image

from capture import CaptureError


def find_adb():
    mac = sys.platform == "darwin"
    executable = "adb" if mac else "adb.exe"
    sdk = (Path.home() / "Library/Android/sdk" if mac else
           Path(os.environ.get("LOCALAPPDATA", Path.home())) / "Android" / "Sdk")
    for root in (os.environ.get("ANDROID_HOME"), os.environ.get("ANDROID_SDK_ROOT"),
                 sdk):
        if root:
            path = Path(root) / "platform-tools" / executable
            if path.is_file() and (not mac or os.access(path, os.X_OK)):
                return str(path)
    if mac:
        # Finder does not inherit the shell's Homebrew PATH.
        for path in (Path("/opt/homebrew/bin/adb"), Path("/usr/local/bin/adb")):
            if path.is_file() and os.access(path, os.X_OK):
                return str(path)
    return shutil.which(executable)


def android_devices(listing):
    devices = []
    for line in listing.splitlines():
        parts = line.split()
        if len(parts) < 2:
            continue
        serial, state, *details = parts
        # USB serials have no TCP endpoint or mDNS suffix. Windows may omit usb:.
        if serial.startswith("emulator-") or not re.fullmatch(r"[A-Za-z0-9_-]+", serial):
            continue
        if state not in ("device", "offline", "unauthorized"):
            continue
        model = next((part[6:].replace("_", " ") for part in details if part.startswith("model:")), "")
        devices.append((serial, model or "Android", state))
    return devices


async def adb_command(adb, *args):
    try:
        result = await asyncio.to_thread(
            subprocess.run, [adb, *args], capture_output=True, timeout=6,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise CaptureError("O Android não respondeu. Confira o cabo e a depuração USB.") from exc
    if result.returncode:
        stderr = result.stderr.decode(errors="replace").lower()
        if "unauthorized" in stderr:
            raise CaptureError("Desbloqueie o Android e toque em Permitir depuração USB.")
        raise CaptureError("A conexão com o Android foi interrompida. Confira o cabo e busque novamente.")
    return result.stdout


async def list_android():
    adb = find_adb()
    if not adb:
        return [], "Para conectar um Android, instale o Android SDK Platform-Tools."
    result = android_devices((await adb_command(adb, "devices", "-l")).decode(errors="replace"))
    if any(state == "unauthorized" for _, _, state in result):
        return result, "No Android, toque em Permitir depuração USB e busque novamente."
    if any(state == "offline" for _, _, state in result):
        return result, "Se um Android aparecer como offline, reconecte o cabo."
    return result, ""


def screen_point(x, y, size):
    return round(x * (size[0] - 1) / 65535), round(y * (size[1] - 1) / 65535)


def android_text(text):
    if not text or any(not " " <= char <= "~" for char in text):
        return None
    # Android's input command decodes %s as a space.
    return "; ".join("input text " + shlex.quote(part.replace(" ", "%s"))
                     for part in re.split(r"(?<=%)(?=s)", text))


_BUTTONS = {"home": "HOME", "lock": "SLEEP", "volume-up": "VOLUME_UP", "volume-down": "VOLUME_DOWN"}
_KEYS = {"Return": "ENTER", "KP_Enter": "ENTER", "BackSpace": "DEL", "Delete": "FORWARD_DEL",
         "Tab": "TAB", "Escape": "BACK", "Left": "DPAD_LEFT", "Right": "DPAD_RIGHT",
         "Up": "DPAD_UP", "Down": "DPAD_DOWN"}


class AndroidInput:
    def __init__(self, adb, serial):
        self.adb = adb
        self.serial = serial
        self.loop = asyncio.get_running_loop()
        self.queue = asyncio.Queue(maxsize=64)
        self.size = None
        self.pointer = None

    def post(self, event, *args):
        def enqueue():
            if not self.queue.full():
                self.queue.put_nowait((event, args))
        if not self.loop.is_closed():
            with suppress(RuntimeError):
                self.loop.call_soon_threadsafe(enqueue)

    def command(self, event, args):
        if self.size is None:
            return None
        if event == "touch":
            self.pointer = (screen_point(*args[1:], self.size), self.size, time.monotonic())
        elif event == "release":
            self.pointer = None
        elif event == "finish-touch" and self.pointer:
            start, size, started_at = self.pointer
            self.pointer = None
            if size != self.size:
                return None
            end = screen_point(*args, size)
            duration = min(1500, round((time.monotonic() - started_at) * 1000))
            if max(abs(a - b) for a, b in zip(start, end)) <= 6 and duration < 450:
                return f"input tap {end[0]} {end[1]}"
            return f"input swipe {start[0]} {start[1]} {end[0]} {end[1]} {max(100, duration)}"
        elif event == "scroll":
            x1, y1 = screen_point(*args[:2], self.size)
            x2, y2 = screen_point(*args[2:], self.size)
            return f"input swipe {x1} {y1} {x2} {y2} 180"
        elif event == "back":
            return "input keyevent KEYCODE_BACK"
        elif event == "button" and args[0] in _BUTTONS:
            return "input keyevent KEYCODE_" + _BUTTONS[args[0]]
        elif event == "key":
            keysym, char = args
            if keysym in _KEYS:
                return "input keyevent KEYCODE_" + _KEYS[keysym]
            return android_text(char)
        elif event == "paste":
            return android_text(args[0][:500])
        return None

    async def run(self):
        while True:
            event, args = await self.queue.get()
            command = self.command(event, args)
            if command:
                await adb_command(self.adb, "-s", self.serial, "shell", command)


async def view_android(serial, status, show, on_input):
    adb = find_adb()
    if not adb:
        raise CaptureError("Instale o Android SDK Platform-Tools para conectar um Android.")
    status("Preparando a tela do Android por USB…")
    channel = AndroidInput(adb, serial)

    ready = asyncio.Event()

    async def capture():
        while True:
            data = await adb_command(adb, "-s", serial, "exec-out", "screencap", "-p")
            try:
                with Image.open(io.BytesIO(data)) as image:
                    channel.size = image.size
                    image.thumbnail((1200, 1200), Image.Resampling.BILINEAR)
                    show(image.convert("RGB"), "Android conectado por USB", 0)
                    if not ready.is_set():
                        on_input(channel)
                        ready.set()
            except (OSError, ValueError) as exc:
                raise CaptureError("O Android não enviou uma tela válida. Desbloqueie e tente novamente.") from exc
            await asyncio.sleep(0.12)

    capture_task = asyncio.create_task(capture())
    input_task = asyncio.create_task(channel.run())
    try:
        await asyncio.gather(capture_task, input_task)
    finally:
        for task in (capture_task, input_task):
            task.cancel()
        await asyncio.gather(capture_task, input_task, return_exceptions=True)
        on_input(None)
