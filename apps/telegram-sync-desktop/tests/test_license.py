import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from urllib.error import URLError

from local_app.domain import UserError
from local_app.engine import Engine
from local_app.license import LICENSE_URL, request_license
from local_app.store import Store


class LicenseRequestTests(unittest.TestCase):
    def test_sends_only_license_and_canonical_account_id(self):
        with patch("local_app.license.OPENER") as opener:
            opener.open.return_value.__enter__.return_value.read.return_value = b'{"ok":true}'
            request_license("test-license", "321", register=True)
            request = opener.open.call_args.args[0]
            self.assertEqual(request.full_url, LICENSE_URL)
            self.assertEqual(request.get_method(), "POST")
            self.assertEqual(json.loads(request.data), {
                "license": "test-license", "telegramId": "321", "register": True
            })

    def test_fails_closed_on_network_error(self):
        with patch("local_app.license.OPENER") as opener:
            opener.open.side_effect = URLError("private-detail")
            with self.assertRaisesRegex(UserError, "Mousefy") as error:
                request_license("test-license", "321")
            self.assertNotIn("private-detail", str(error.exception))


class DesktopLicenseTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.store = Store(Path(self.temp.name) / "desktop.sqlite")
        self.check = MagicMock()
        self.engine = Engine(self.store, license_check=self.check)
        self.tg = MagicMock(
            connect=AsyncMock(), disconnect=AsyncMock(),
            is_user_authorized=AsyncMock(return_value=True),
            get_me=AsyncMock(return_value=SimpleNamespace(id=321, first_name="Test")),
        )
        self.addCleanup(self.temp.cleanup)
        self.addCleanup(self.store.close)

    def protect_mocks(self):
        return patch.multiple(
            "local_app.engine", protect=lambda value: "sealed:" + value,
            unprotect=lambda value: value.removeprefix("sealed:"),
        )

    async def test_start_blocks_before_connecting_without_license(self):
        with patch("local_app.engine.telegram_client") as client:
            with self.assertRaisesRegex(UserError, "licença"):
                await self.engine.begin_login("123", "a" * 32, "+5511999999999")
            client.assert_not_called()

    async def test_legacy_session_is_kept_but_registered_only_on_activation(self):
        sealed = 'sealed:{"session":"session","api_id":123,"api_hash":"secret","label":"Conta"}'
        self.store.save_account(sealed)
        with self.protect_mocks(), patch("local_app.engine.telegram_client", return_value=self.tg):
            with self.assertRaises(UserError):
                await self.engine.connected()
            self.assertEqual(self.store.setting("account"), sealed)
            self.tg.connect.assert_not_awaited()
            await self.engine.activate_license("test-license")
            self.assertEqual(self.store.setting("account"), sealed)
            self.check.assert_called_with("test-license", "321", register=True)
            self.check.reset_mock()
            await self.engine.connected()
            self.check.assert_called_once_with("test-license", "321", register=False)
            self.check.side_effect = UserError("Conta liberada no painel.")
            with self.assertRaisesRegex(UserError, "painel"):
                await self.engine.connected()
            self.assertEqual(self.store.setting("account"), sealed)
