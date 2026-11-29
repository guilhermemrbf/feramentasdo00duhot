import unittest
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch

from local_app.engine import Engine


class QrTests(unittest.IsolatedAsyncioTestCase):
    async def test_qr_is_emitted_and_validated_before_account_is_saved(self):
        store = MagicMock()
        store.setting.return_value = None
        emit = MagicMock()
        engine = Engine(store, emit, license_check=MagicMock())
        engine.verify_license = AsyncMock()
        tg = AsyncMock()
        qr = AsyncMock()
        qr.url = 'tg://login?token=fixture'
        qr.expires = datetime.now(timezone.utc).replace(year=2090)
        tg.qr_login.return_value = qr
        tg.is_user_authorized.return_value = True
        tg.get_me.return_value = MagicMock(id=123, bot=False, first_name='Conta fixture')
        tg.session.save = MagicMock(return_value='session-fixture')
        with patch('local_app.engine.telegram_client', return_value=tg), patch('local_app.engine.protect', return_value='sealed'):
            self.assertEqual(await engine.begin_qr_login('123', 'a' * 32), 'connected')
        emit.assert_any_call('login_qr', qr.url)
        qr.wait.assert_awaited_once()
        engine.verify_license.assert_awaited_with('123', register=True)
        store.save_account.assert_called_once_with('sealed')
