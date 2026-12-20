from importlib.util import find_spec
from pathlib import Path
import unittest
from unittest.mock import Mock, patch

import main
from local_app import secrets
from local_app.domain import UserError


class MacTests(unittest.TestCase):
    def test_application_support(self):
        with patch("sys.platform", "darwin"):
            self.assertEqual(main.data_directory(), Path.home() / "Library/Application Support/Mousefy/TelegramSync")

    @unittest.skipUnless(find_spec("cryptography"), "install macOS dependencies for Fernet tests")
    def test_mac_session_uses_persistent_key_and_rejects_tampering(self):
        vault = Mock()
        vault.get_password.return_value = None
        with patch("sys.platform", "darwin"), patch.object(secrets, "_keychain", return_value=vault, create=True):
            sealed = secrets.protect("test-session")
            self.assertTrue(sealed.startswith("keychain:"))
            self.assertNotIn("test-session", sealed)
            vault.get_password.return_value = vault.set_password.call_args.args[2]
            self.assertEqual(secrets.unprotect(sealed), "test-session")
            with self.assertRaises(UserError):
                secrets.unprotect(sealed[:-5])
            vault.get_password.return_value = None
            with self.assertRaises(UserError):
                secrets.unprotect(sealed)
            vault.set_password.assert_called_once()

    def test_no_fallback_when_keychain_denied(self):
        with patch("sys.platform", "darwin"), patch.object(secrets, "_keychain", side_effect=RuntimeError("sensitive"), create=True):
            with self.assertRaisesRegex(UserError, "Chaves") as result:
                secrets.protect("private")
            self.assertNotIn("sensitive", str(result.exception))

    def test_build_rejects_non_mac_hosts_before_starting(self):
        import build_macos
        with patch("sys.platform", "win32"), patch.object(build_macos, "run") as run:
            with self.assertRaisesRegex(SystemExit, "Mac"):
                build_macos.main()
            run.assert_not_called()
