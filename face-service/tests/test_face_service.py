from __future__ import annotations

import base64
import io
import json
import time

import numpy as np
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from PIL import Image

from app.config import Settings, get_settings
from app.cv_pipeline import DetectedFace, extract_embedding
from app.main import app
from app.security import (
    compute_hmac_signature,
    decrypt_embedding_payload,
    encrypt_embedding_payload,
    verify_hmac_signature,
)

TEST_SECRET = "test-shared-secret-32-bytes-minimum-key"
TEST_FERNET_KEY = Fernet.generate_key().decode("ascii")


def _get_test_settings() -> Settings:
    return Settings(
        face_service_env="test",
        face_service_shared_secret=TEST_SECRET,
        biometric_encryption_key=TEST_FERNET_KEY,
    )


app.dependency_overrides[get_settings] = _get_test_settings
client = TestClient(app)


def _signed_headers(body: dict) -> tuple[bytes, dict[str, str]]:
    raw = json.dumps(body).encode("utf-8")
    ts = str(int(time.time()))
    sig = compute_hmac_signature(ts, raw, TEST_SECRET)
    return raw, {
        "Content-Type": "application/json",
        "X-Aegis-Timestamp": ts,
        "X-Aegis-Signature": sig,
    }


def _make_blank_jpeg_b64(width: int = 160, height: int = 160, color: int = 128) -> str:
    arr = np.full((height, width, 3), color, dtype=np.uint8)
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, format="JPEG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


def test_health_endpoint() -> None:
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["algorithm_version"] == "aegis-lbphog-v1"


def test_hmac_authentication_rejects_unsigned_and_expired_requests() -> None:
    payload = {"frame_base64": _make_blank_jpeg_b64(), "allow_multiple": False}

    # Missing signature
    res_unsigned = client.post("/v1/detect", json=payload)
    assert res_unsigned.status_code == 401

    # Expired timestamp (> 30s drift)
    raw = json.dumps(payload).encode("utf-8")
    old_ts = str(int(time.time()) - 120)
    old_sig = compute_hmac_signature(old_ts, raw, TEST_SECRET)
    assert verify_hmac_signature(old_ts, old_sig, raw, TEST_SECRET) is False

    # Valid signature
    raw, headers = _signed_headers(payload)
    res_signed = client.post("/v1/detect", content=raw, headers=headers)
    assert res_signed.status_code == 200
    data = res_signed.json()
    assert data["valid"] is False
    assert data["face_count"] == 0


def test_fernet_encryption_roundtrip_and_tamper_detection() -> None:
    key_bytes = TEST_FERNET_KEY.encode("ascii")
    original = {"algorithm_version": "aegis-lbphog-v1", "vector": [0.1, 0.2, 0.3, 0.4]}
    encrypted, digest = encrypt_embedding_payload(original, key_bytes)

    assert encrypted.startswith("v1:")
    assert len(digest) == 64

    decrypted = decrypt_embedding_payload(encrypted, key_bytes, expected_hash=digest)
    assert decrypted == original

    # Tampered ciphertext must fail
    tampered = encrypted[:-4] + "AAAA"
    try:
        decrypt_embedding_payload(tampered, key_bytes)
        assert False, "Expected ValueError on tampered ciphertext"
    except ValueError:
        pass

    # Wrong hash must fail
    try:
        decrypt_embedding_payload(encrypted, key_bytes, expected_hash="0" * 64)
        assert False, "Expected ValueError on hash mismatch"
    except ValueError:
        pass


def test_embedding_extraction_produces_unit_l2_vector() -> None:
    rng = np.random.default_rng(42)
    synthetic = rng.integers(30, 220, size=(200, 200, 3), dtype=np.uint8)
    face = DetectedFace(
        x=20, y=20, w=140, h=140, blur_variance=120.0, brightness=125.0, quality_score=0.9
    )
    vec = extract_embedding(synthetic, face)
    assert vec.ndim == 1
    assert vec.shape[0] > 500
    assert abs(float(np.linalg.norm(vec)) - 1.0) < 1e-4


def test_enroll_rejects_no_face_frames() -> None:
    payload = {"frames_base64": [_make_blank_jpeg_b64()]}
    raw, headers = _signed_headers(payload)
    res = client.post("/v1/enroll", content=raw, headers=headers)
    assert res.status_code == 400
    assert "exactly one clear face" in res.json()["detail"]


def test_recognize_handles_no_face_without_error() -> None:
    payload = {
        "frame_base64": _make_blank_jpeg_b64(),
        "multi_face": False,
        "candidates": [],
    }
    raw, headers = _signed_headers(payload)
    res = client.post("/v1/recognize", content=raw, headers=headers)
    assert res.status_code == 200
    data = res.json()
    assert data["face_count"] == 0
    assert data["matches"] == []


def test_def012_invalid_content_length_returns_400() -> None:
    payload = {"frame_base64": _make_blank_jpeg_b64(), "allow_multiple": False}
    raw, headers = _signed_headers(payload)
    headers["Content-Length"] = "not-a-number"
    res = client.post("/v1/detect", content=raw, headers=headers)
    assert res.status_code == 400


def test_def013_invalid_image_dimensions_and_corrupted_bytes_return_400() -> None:
    # Too small (< 48x48)
    tiny_payload = {
        "frame_base64": _make_blank_jpeg_b64(width=16, height=16),
        "allow_multiple": False,
    }
    raw, headers = _signed_headers(tiny_payload)
    res_tiny = client.post("/v1/detect", content=raw, headers=headers)
    assert res_tiny.status_code == 400
    assert "dimensions" in res_tiny.json()["detail"].lower()

    # Corrupted base64 image bytes
    corrupt_payload = {
        "frame_base64": base64.b64encode(b"not-a-valid-image-file-bytes-1234567890").decode("ascii"),
        "allow_multiple": False,
    }
    raw2, headers2 = _signed_headers(corrupt_payload)
    res_corrupt = client.post("/v1/detect", content=raw2, headers=headers2)
    assert res_corrupt.status_code == 400


def test_def011_algorithm_version_mismatch_template_is_skipped(monkeypatch) -> None:
    from app import cv_pipeline

    settings = _get_test_settings()
    key_bytes = settings.resolve_fernet_key()
    rng = np.random.default_rng(7)
    img_arr = rng.integers(50, 200, size=(160, 160, 3), dtype=np.uint8)
    buf = io.BytesIO()
    Image.fromarray(img_arr).save(buf, format="JPEG")
    frame_b64 = base64.b64encode(buf.getvalue()).decode("ascii")

    fake_face = DetectedFace(
        x=10, y=10, w=120, h=120, blur_variance=150.0, brightness=125.0, quality_score=0.95
    )
    monkeypatch.setattr(cv_pipeline, "detect_faces", lambda bgr, max_faces=12: [fake_face])

    probe_vec = extract_embedding(cv_pipeline.decode_base64_image(frame_b64), fake_face)
    wrong_ver_enc, wrong_ver_hash = encrypt_embedding_payload(
        {"algorithm_version": "legacy-v0", "vector": probe_vec.tolist()},
        key_bytes,
    )
    result = cv_pipeline.recognize_from_frame(
        frame_b64,
        candidates=[
            {
                "user_id": "00000000-0000-4000-8000-000000000099",
                "encrypted_template": wrong_ver_enc,
                "template_hash": wrong_ver_hash,
            }
        ],
        settings=settings,
    )
    assert result["face_count"] == 1
    assert len(result["matches"]) == 1
    assert result["matches"][0]["decision"] == "unrecognized"
    assert result["matches"][0]["user_id"] is None


def test_def016_settings_env_file_includes_root_env_local() -> None:
    env_files = Settings.model_config.get("env_file")
    assert isinstance(env_files, tuple)
    env_names = [str(p) for p in env_files]
    assert any(p.endswith(".env.local") for p in env_names)
    assert any(p.endswith("face-service/.env") for p in env_names)


def test_def016_three_sample_enrollment_and_recognition_roundtrip(monkeypatch) -> None:
    from app import cv_pipeline

    rng = np.random.default_rng(123)
    img_arr = rng.integers(45, 210, size=(180, 180, 3), dtype=np.uint8)
    buf = io.BytesIO()
    Image.fromarray(img_arr).save(buf, format="JPEG")
    frame_b64 = base64.b64encode(buf.getvalue()).decode("ascii")

    fake_face = DetectedFace(
        x=20, y=20, w=130, h=130, blur_variance=140.0, brightness=125.0, quality_score=0.92
    )
    monkeypatch.setattr(cv_pipeline, "detect_faces", lambda bgr, max_faces=12: [fake_face])

    # 1. Three capture-sample quality checks succeed via /v1/detect
    for _ in range(3):
        raw_d, headers_d = _signed_headers({"frame_base64": frame_b64, "allow_multiple": False})
        res_d = client.post("/v1/detect", content=raw_d, headers=headers_d)
        assert res_d.status_code == 200
        assert res_d.json()["valid"] is True

    # 2. Save 3-sample encrypted template via /v1/enroll
    raw_e, headers_e = _signed_headers({"frames_base64": [frame_b64, frame_b64, frame_b64]})
    res_e = client.post("/v1/enroll", content=raw_e, headers=headers_e)
    assert res_e.status_code == 200
    enrolled = res_e.json()
    assert enrolled["encrypted_template"].startswith("v1:")
    assert enrolled["samples_count"] == 3

    # 3. Encrypted template can be decrypted and matched via /v1/recognize
    raw_r, headers_r = _signed_headers(
        {
            "frame_base64": frame_b64,
            "multi_face": False,
            "candidates": [
                {
                    "user_id": "10000000-0000-4000-8000-000000000042",
                    "encrypted_template": enrolled["encrypted_template"],
                    "template_hash": enrolled["template_hash"],
                }
            ],
        }
    )
    res_r = client.post("/v1/recognize", content=raw_r, headers=headers_r)
    assert res_r.status_code == 200
    rec = res_r.json()
    assert rec["face_count"] == 1
    assert rec["matches"][0]["user_id"] == "10000000-0000-4000-8000-000000000042"
    assert rec["matches"][0]["decision"] == "auto_matched"


def test_production_settings_rejects_missing_encryption_key_and_shared_secret() -> None:
    prod_settings = Settings(
        _env_file=None,
        face_service_env="production",
        face_service_shared_secret="",
        biometric_encryption_key="",
    )
    try:
        prod_settings.resolve_fernet_key()
        assert False, "Expected RuntimeError when BIOMETRIC_ENCRYPTION_KEY is missing in production"
    except RuntimeError as exc:
        assert "BIOMETRIC_ENCRYPTION_KEY" in str(exc)

    try:
        prod_settings.resolve_shared_secret()
        assert False, "Expected RuntimeError when FACE_SERVICE_SHARED_SECRET is missing in production"
    except RuntimeError as exc:
        assert "FACE_SERVICE_SHARED_SECRET" in str(exc)
