import asyncio
import io
import unittest
from unittest.mock import AsyncMock, Mock, patch

from PIL import Image

from android_usb import AndroidInput, android_devices, android_text, list_android, screen_point, view_android


class AndroidUsbTests(unittest.IsolatedAsyncioTestCase):
    def test_only_physical_android_devices_are_listed(self):
        listing = """List of devices attached
ABC123 device usb:1-1 product:test model:Pixel_8 transport_id:1
ZYX987 unauthorized transport_id:2
DEF456 offline transport_id:3
emulator-5554 device model:sdk transport_id:4
192.0.2.1:5555 device model:Phone transport_id:5
adb-X-xyz._adb-tls-connect._tcp device model:Phone transport_id:6
"""
        self.assertEqual(android_devices(listing), [
            ("ABC123", "Pixel 8", "device"),
            ("ZYX987", "Android", "unauthorized"),
            ("DEF456", "Android", "offline"),
        ])

    async def test_pointer_uses_current_frame_dimensions(self):
        self.assertEqual(screen_point(65535, 65535, (1080, 2400)), (1079, 2399))
        self.assertEqual(screen_point(32768, 32768, (2400, 1080)), (1200, 540))
        controller = AndroidInput("adb.exe", "ABC123")
        self.assertIsNone(controller.command("back", ()))
        controller.size = (1080, 2400)
        controller.command("touch", ("contact", 0, 0))
        self.assertEqual(controller.command("finish-touch", (0, 0)), "input tap 0 0")
        controller.command("touch", ("contact", 0, 0))
        controller.size = (2400, 1080)
        self.assertIsNone(controller.command("finish-touch", (0, 0)))

    def test_text_is_passed_as_one_quoted_remote_argument(self):
        self.assertEqual(android_text("oi; teste"), "input text 'oi;%steste'")
        self.assertEqual(android_text("%s"), "input text %; input text s")
        self.assertIsNone(android_text("olá"))

    async def test_missing_adb_and_pending_authorization_have_guidance(self):
        with patch("android_usb.find_adb", return_value=None):
            devices, note = await list_android()
        self.assertEqual(devices, [])
        self.assertIn("Platform-Tools", note)
        with patch("android_usb.find_adb", return_value="adb.exe"), patch(
            "android_usb.adb_command", new=AsyncMock(return_value=b"ABC123 unauthorized\n")
        ):
            devices, note = await list_android()
        self.assertEqual(devices, [("ABC123", "Android", "unauthorized")])
        self.assertIn("Permitir depuração USB", note)

    async def test_view_renders_and_controls_only_selected_serial_and_releases_session(self):
        picture = io.BytesIO()
        Image.new("RGB", (72, 160), "blue").save(picture, "PNG")
        command_sent = asyncio.Event()

        async def adb(_executable, *_args):
            if "shell" in _args:
                command_sent.set()
                return b""
            return picture.getvalue()

        on_frame = Mock()
        inputs = []

        def on_input(channel):
            inputs.append(channel)
            if channel:
                channel.post("button", "home")

        with patch("android_usb.find_adb", return_value="adb.exe"), patch(
            "android_usb.adb_command", new=AsyncMock(side_effect=adb)
        ) as run:
            session = asyncio.create_task(view_android("ABC123", Mock(), on_frame, on_input))
            try:
                await asyncio.wait_for(command_sent.wait(), timeout=2)
                self.assertEqual(on_frame.call_args.args[0].size, (72, 160))
                run.assert_any_await("adb.exe", "-s", "ABC123", "exec-out", "screencap", "-p")
                run.assert_any_await("adb.exe", "-s", "ABC123", "shell", "input keyevent KEYCODE_HOME")
            finally:
                session.cancel()
                with self.assertRaises(asyncio.CancelledError):
                    await session
        self.assertIsNone(inputs[-1])
