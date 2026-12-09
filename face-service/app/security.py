from __future__ import annotations

import hashlib
import hmac
import json
import time
from typing import Any, Optional

from cryptography.fernet import Fernet, InvalidToken

ENCRYPTION_VERSION_PREFIX = "v1:"


def compute_hmac_signature(timestamp_str: str, raw_body: bytes, shared_secret: str) -> str:
    mac = hmac.new(shared_secret.encode("utf-8"), digestmod=hashlib.sha256)
    mac.update(timestamp_str.encode("utf-8"))
    mac.update(b".")
    mac.update(raw_body)
    return mac.hexdigest()


def verify_hmac_signature(
    timestamp_str: Optional[str],
    signature: Optional[str],
    raw_body: bytes,
    shared_secret: str,
    replay_window_seconds: int = 30,
) -> bool:
    if not timestamp_str or not signature:
        return False

    try:
        req_ts = int(timestamp_str)
    except ValueError:
        return False

    now_ts = int(time.time())
    if abs(now_ts - req_ts) > replay_window_seconds:
        return False

    expected = compute_hmac_signature(timestamp_str, raw_body, shared_secret)
    return hmac.compare_digest(expected, signature.strip().lower())


def encrypt_embedding_payload(
    payload: dict[str, Any], fernet_key: bytes
) -> tuple[str, str]:
    """
    Serializes the biometric embedding payload to canonical JSON, computes its
    SHA-256 digest, and encrypts it using versioned Fernet authenticated encryption.
    """
    canonical = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    digest = hashlib.sha256(canonical).hexdigest()
    token = Fernet(fernet_key).encrypt(canonical).decode("ascii")
    return f"{ENCRYPTION_VERSION_PREFIX}{token}", digest


def decrypt_embedding_payload(
    encrypted_template: str,
    fernet_key: bytes,
    expected_hash: Optional[str] = None,
) -> dict[str, Any]:
    """
    Decrypts a versioned Fernet biometric template and validates integrity hash.
    """
    if not encrypted_template.startswith(ENCRYPTION_VERSION_PREFIX):
        raise ValueError("Unsupported biometric template encryption version.")

    token = encrypted_template[len(ENCRYPTION_VERSION_PREFIX) :].encode("ascii")
    try:
        plaintext = Fernet(fernet_key).decrypt(token)
    except InvalidToken as exc:
        raise ValueError("Biometric template failed authenticated decryption.") from exc

    if expected_hash:
        actual_hash = hashlib.sha256(plaintext).hexdigest()
        if not hmac.compare_digest(actual_hash, expected_hash):
            raise ValueError("Biometric template integrity hash mismatch.")

    data = json.loads(plaintext.decode("utf-8"))
    if not isinstance(data, dict) or "vector" not in data:
        raise ValueError("Malformed biometric template payload.")
    return data
