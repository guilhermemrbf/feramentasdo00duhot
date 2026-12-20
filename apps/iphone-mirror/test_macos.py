import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import android_usb
import espelho


class MacTests(unittest.TestCase):
    def test_finder_launch_finds_android_studio_sdk(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {}, clear=True), \
                patch("sys.platform", "darwin"), patch.object(Path, "home", return_value=Path(tmp)):
            tool = Path(tmp) / "Library/Android/sdk/platform-tools/adb"
            tool.parent.mkdir(parents=True)
            tool.touch(mode=0o755)
            self.assertEqual(android_usb.find_adb(), str(tool))
            self.assertEqual(espelho.log_directory(), Path(tmp) / "Library/Logs/iPhoneEspelho")

    def test_windows_still_prefers_explicit_sdk(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {"ANDROID_HOME": tmp}), \
                patch("sys.platform", "win32"):
            tool = Path(tmp) / "platform-tools/adb.exe"
            tool.parent.mkdir()
            tool.touch()
            self.assertEqual(android_usb.find_adb(), str(tool))

    def test_build_rejects_non_mac_hosts_before_starting(self):
        import build_macos
        with patch("sys.platform", "win32"), patch.object(build_macos, "run") as run:
            with self.assertRaisesRegex(SystemExit, "Mac"):
                build_macos.main()
            run.assert_not_called()
