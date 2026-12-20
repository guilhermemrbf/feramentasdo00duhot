"""Windows DPAPI or a local Fernet key kept in the macOS login Keychain."""
import sys
from threading import Lock
import base64
import ctypes
import os
from ctypes import wintypes
from .domain import UserError

class Blob(ctypes.Structure):
    _fields_ = [('size', wintypes.DWORD), ('data', ctypes.POINTER(ctypes.c_byte))]


def _transform(value, decrypt=False):
    if os.name != 'nt':
        raise UserError('Esta versão protege contas com o Windows. Execute no Windows 10 ou 11.')
    buffer = ctypes.create_string_buffer(value)
    source = Blob(len(value), ctypes.cast(buffer, ctypes.POINTER(ctypes.c_byte)))
    output = Blob()
    crypt = ctypes.WinDLL('crypt32', use_last_error=True)
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.LocalFree.argtypes = [ctypes.c_void_p]
    kernel.LocalFree.restype = ctypes.c_void_p
    # CRYPTPROTECT_UI_FORBIDDEN; scope defaults to the current Windows user.
    if decrypt:
        function = crypt.CryptUnprotectData
        function.argtypes = [ctypes.POINTER(Blob), ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(Blob)]
        ok = function(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(output))
    else:
        function = crypt.CryptProtectData
        function.argtypes = [ctypes.POINTER(Blob), wintypes.LPCWSTR, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(Blob)]
        ok = function(ctypes.byref(source), 'Telegram Sync', None, None, None, 1, ctypes.byref(output))
    if not ok:
        raise UserError('O Windows não conseguiu proteger ou abrir esta conta. Conecte novamente neste usuário do Windows.')
    try:
        return ctypes.string_at(output.data, output.size)
    finally:
        kernel.LocalFree(ctypes.cast(output.data, ctypes.c_void_p))


_SERVICE = "com.mousefy.telegram-sync"
_ACCOUNT = "local-encryption-v1"
_KEY_LOCK = Lock()


def _keychain():
    # Select the native backend explicitly. Never fall back to a file-based keyring.
    from keyring.backends.macOS import Keyring
    return Keyring()


def _mac_cipher(create):
    try:
        vault = _keychain()
        from cryptography.fernet import Fernet
        with _KEY_LOCK:
            key = vault.get_password(_SERVICE, _ACCOUNT)
            if key is None and create:
                key = Fernet.generate_key().decode("ascii")
                vault.set_password(_SERVICE, _ACCOUNT, key)
            return Fernet(key)
    except Exception:
        raise UserError("Confira o acesso às Chaves do macOS e conecte novamente.") from None


def protect(text):
    if sys.platform == "darwin":
        return "keychain:" + _mac_cipher(True).encrypt(text.encode()).decode("ascii")
    return 'dpapi:' + base64.b64encode(_transform(text.encode())).decode('ascii')


def unprotect(text):
    if sys.platform == "darwin":
        if not text.startswith("keychain:"):
            raise UserError("Formato de credencial local inválido.")
        cipher = _mac_cipher(False)
        from cryptography.fernet import InvalidToken
        try:
            return cipher.decrypt(text.removeprefix("keychain:").encode("ascii")).decode()
        except (InvalidToken, UnicodeError):
            raise UserError("Credencial local inválida. Conecte novamente.") from None
    if not text.startswith('dpapi:'):
        raise UserError('Formato de credencial local inválido.')
    try:
        return _transform(base64.b64decode(text[6:], validate=True), decrypt=True).decode()
    except (ValueError, UnicodeError):
        raise UserError('Credencial local inválida. Conecte novamente.') from None
