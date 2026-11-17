"""Current-user Windows DPAPI storage for the scoped processor credential."""
import ctypes
import os
import re
from ctypes import wintypes
from pathlib import Path


class Blob(ctypes.Structure):
    _fields_ = [('cbData', wintypes.DWORD), ('pbData', ctypes.POINTER(ctypes.c_ubyte))]


def _transform(data: bytes, encrypt: bool) -> bytes:
    if os.name != 'nt':
        raise OSError('Windows DPAPI is required')
    source = (ctypes.c_ubyte * len(data)).from_buffer_copy(data)
    incoming = Blob(len(data), source)
    output = Blob()
    crypt32 = ctypes.WinDLL('crypt32', use_last_error=True)
    kernel32 = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel32.LocalFree.argtypes = [wintypes.HLOCAL]
    kernel32.LocalFree.restype = wintypes.HLOCAL
    if encrypt:
        fn = crypt32.CryptProtectData
        fn.argtypes = [ctypes.POINTER(Blob), wintypes.LPCWSTR, ctypes.c_void_p,
                       ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(Blob)]
        ok = fn(ctypes.byref(incoming), None, None, None, None, 1, ctypes.byref(output))
    else:
        fn = crypt32.CryptUnprotectData
        fn.argtypes = [ctypes.POINTER(Blob), ctypes.c_void_p, ctypes.c_void_p,
                       ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(Blob)]
        ok = fn(ctypes.byref(incoming), None, None, None, None, 1, ctypes.byref(output))
    if not ok:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        return ctypes.string_at(output.pbData, output.cbData)
    finally:
        ctypes.memset(output.pbData, 0, output.cbData)
        kernel32.LocalFree(ctypes.cast(output.pbData, wintypes.HLOCAL))
        ctypes.memset(source, 0, len(data))


def save_credential(path, token):
    if not isinstance(token, str) or not re.fullmatch(r'[A-Za-z0-9_-]{40,}', token):
        raise ValueError('Credencial inválida')
    path = Path(path)
    if not path.parent.is_dir():
        raise ValueError('Diretório de credenciais inexistente')
    protected = _transform(token.encode('ascii'), True)
    temp = path.with_name(path.name + '.new')
    try:
        with temp.open('xb') as stream:
            stream.write(protected)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp, path)
    finally:
        if temp.exists(): temp.unlink()


def load_credential(path):
    raw = Path(path).read_bytes()
    if not 1 <= len(raw) <= 16384:
        raise ValueError('Credencial protegida inválida')
    value = _transform(raw, False).decode('ascii')
    if not re.fullmatch(r'[A-Za-z0-9_-]{40,}', value):
        raise ValueError('Credencial protegida inválida')
    return value
