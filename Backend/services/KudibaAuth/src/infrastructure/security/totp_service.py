import base64
import hashlib
import hmac
import os
import secrets
import struct
import time
import uuid
from typing import List, Optional, Tuple
from urllib.parse import quote

from cryptography.hazmat.primitives.ciphers.aead import AESGCM


class TotpService:
    def __init__(self, encryption_key: str = "", fallback_secret: str = "", issuer: str = "Kudiba ERP"):
        self._issuer = issuer
        self._key = self._derive_key(encryption_key, fallback_secret)

    @staticmethod
    def _derive_key(encryption_key: str, fallback_secret: str) -> bytes:
        raw = (encryption_key or "").strip()
        if raw:
            if len(raw) == 64:
                try:
                    return bytes.fromhex(raw)
                except ValueError:
                    pass
            try:
                decoded = base64.b64decode(raw, validate=True)
                if len(decoded) == 32:
                    return decoded
            except Exception:
                pass
            return hashlib.sha256(raw.encode("utf-8")).digest()
        seed = f"kudiba-mfa-totp:{fallback_secret}".encode("utf-8")
        return hashlib.sha256(seed).digest()

    def generate_secret(self) -> str:
        return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")

    def build_otpauth_uri(self, email: str, secret: str) -> str:
        label = quote(f"{self._issuer}:{email}")
        issuer_param = quote(self._issuer)
        return f"otpauth://totp/{label}?secret={secret}&issuer={issuer_param}&algorithm=SHA1&digits=6&period=30"

    def encrypt_secret(self, user_id: uuid.UUID, secret: str) -> str:
        nonce = os.urandom(12)
        aad = str(user_id).encode("utf-8")
        ciphertext = AESGCM(self._key).encrypt(nonce, secret.encode("utf-8"), aad)
        return base64.b64encode(nonce + ciphertext).decode("ascii")

    def decrypt_secret(self, user_id: uuid.UUID, encrypted: str) -> str:
        raw = base64.b64decode(encrypted.encode("ascii"))
        nonce, ciphertext = raw[:12], raw[12:]
        aad = str(user_id).encode("utf-8")
        return AESGCM(self._key).decrypt(nonce, ciphertext, aad).decode("utf-8")

    @staticmethod
    def _hotp(secret: str, counter: int, digits: int = 6) -> str:
        padded = secret.strip().upper()
        rem = len(padded) % 8
        if rem:
            padded += "=" * (8 - rem)
        key = base64.b32decode(padded, casefold=True)
        msg = struct.pack(">Q", counter)
        digest = hmac.new(key, msg, hashlib.sha1).digest()
        offset = digest[-1] & 0x0F
        code_int = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
        return str(code_int % (10**digits)).zfill(digits)

    def generate_code(self, secret: str, for_time: Optional[int] = None, period: int = 30) -> str:
        ts = int(time.time()) if for_time is None else int(for_time)
        return self._hotp(secret, ts // period)

    def verify_code(
        self,
        secret: str,
        code: str,
        for_time: Optional[int] = None,
        period: int = 30,
        window: int = 1,
    ) -> bool:
        cleaned = "".join(ch for ch in (code or "") if ch.isdigit())
        if len(cleaned) != 6:
            return False
        ts = int(time.time()) if for_time is None else int(for_time)
        base_counter = ts // period
        for offset in range(-window, window + 1):
            expected = self._hotp(secret, base_counter + offset)
            if hmac.compare_digest(expected, cleaned):
                return True
        return False

    @staticmethod
    def generate_recovery_codes(count: int = 8) -> List[str]:
        alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        codes: List[str] = []
        for _ in range(count):
            part1 = "".join(secrets.choice(alphabet) for _ in range(4))
            part2 = "".join(secrets.choice(alphabet) for _ in range(4))
            codes.append(f"{part1}-{part2}")
        return codes

    @staticmethod
    def hash_recovery_code(user_id: uuid.UUID, code: str) -> str:
        normalized = code.strip().upper().replace(" ", "").replace("-", "")
        payload = f"{user_id}:{normalized}".encode("utf-8")
        return hashlib.sha256(payload).hexdigest()

    def hash_recovery_codes(self, user_id: uuid.UUID, codes: List[str]) -> List[str]:
        return [self.hash_recovery_code(user_id, c) for c in codes]

    def consume_recovery_code(
        self,
        user_id: uuid.UUID,
        code: str,
        stored_hashes: List[str],
    ) -> Tuple[bool, List[str]]:
        candidate = self.hash_recovery_code(user_id, code)
        matched_index: Optional[int] = None
        for idx, existing in enumerate(stored_hashes):
            if hmac.compare_digest(existing, candidate):
                matched_index = idx
                break
        if matched_index is None:
            return False, list(stored_hashes)
        remaining = [h for idx, h in enumerate(stored_hashes) if idx != matched_index]
        return True, remaining
