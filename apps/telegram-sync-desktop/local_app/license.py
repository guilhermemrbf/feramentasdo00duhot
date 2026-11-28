"""Validate the desktop entitlement without sending Telegram credentials."""

import json
import re
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

from .domain import UserError

MOUSEFY_URL = "https://mausehot.vercel.app/telegram-sync"
LICENSE_URL = "https://mausehot.vercel.app/api/telegram-license"
LICENSE_REQUIRED = "Ative sua licença do Mousefy neste aplicativo para continuar."


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


OPENER = build_opener(NoRedirect)


def request_license(license_key, telegram_id=None, *, register=False):
    if not re.fullmatch(r"[!-~]{1,512}", license_key):
        raise UserError(LICENSE_REQUIRED)

    payload = {"license": license_key}
    if telegram_id is not None:
        payload["telegramId"] = telegram_id
        if register:
            payload["register"] = True
    request = Request(
        LICENSE_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "Accept": "application/json"},
        method="POST",
    )
    try:
        with OPENER.open(request, timeout=12) as response:
            result = json.loads(response.read(4096))
    except HTTPError as reason:
        status = reason.code
        reason.close()
        if status in (400, 401, 404):
            raise UserError("Licença inválida ou revogada. Copie a licença atual no Mousefy.") from None
        if status in (402, 403):
            raise UserError("A licença exige um plano ativo. Confira sua assinatura no Mousefy.") from None
        if status == 409:
            message = (
                "Limite de contas do Telegram atingido. Gerencie suas conexões no Mousefy."
                if register else
                "Esta conta não está vinculada à licença. Confira suas conexões no Mousefy."
            )
            raise UserError(message) from None
        raise UserError("Não foi possível validar a licença no Mousefy. Tente novamente.") from None
    except (OSError, URLError, ValueError):
        raise UserError("Não foi possível validar a licença no Mousefy. Confira a conexão e tente novamente.") from None
    if not isinstance(result, dict) or result.get("ok") is not True:
        raise UserError("O Mousefy não confirmou a licença. Tente novamente.")
