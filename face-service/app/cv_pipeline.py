from __future__ import annotations

import base64
import io
import os
from dataclasses import dataclass
from typing import Any

import cv2
import numpy as np
from PIL import Image, UnidentifiedImageError

Image.MAX_IMAGE_PIXELS = 16_777_216
MIN_IMAGE_DIM = 48
MAX_IMAGE_DIM = 4096

from app.config import Settings
from app.security import decrypt_embedding_payload, encrypt_embedding_payload


@dataclass
class DetectedFace:
    x: int
    y: int
    w: int
    h: int
    blur_variance: float
    brightness: float
    quality_score: float


def _resolve_cascade_path() -> str:
    candidates = []
    if hasattr(cv2, "data") and hasattr(cv2.data, "haarcascades"):
        candidates.append(
            os.path.join(cv2.data.haarcascades, "haarcascade_frontalface_default.xml")
        )
    cv2_dir = os.path.dirname(cv2.__file__)
    candidates.append(
        os.path.join(cv2_dir, "data", "haarcascade_frontalface_default.xml")
    )
    for path in candidates:
        if os.path.isfile(path):
            return path
    raise RuntimeError("OpenCV haarcascade_frontalface_default.xml not found.")


_CASCADE = cv2.CascadeClassifier(_resolve_cascade_path())


def decode_base64_image(frame_b64: str) -> np.ndarray:
    """
    Decodes a base64-encoded image strictly in memory via Pillow -> BGR NumPy array.
    Never writes raw webcam frames to disk.
    """
    raw_b64 = frame_b64.split(",", 1)[1] if "," in frame_b64 else frame_b64
    try:
        raw_bytes = base64.b64decode(raw_b64, validate=True)
    except Exception as exc:
        raise ValueError("Invalid base64 image payload.") from exc

    if len(raw_bytes) == 0:
        raise ValueError("Empty image payload.")

    try:
        with Image.open(io.BytesIO(raw_bytes)) as img:
            w, h = img.size
            if w < MIN_IMAGE_DIM or h < MIN_IMAGE_DIM or w > MAX_IMAGE_DIM or h > MAX_IMAGE_DIM:
                raise ValueError(
                    f"Image dimensions ({w}x{h}) must be between {MIN_IMAGE_DIM}px and {MAX_IMAGE_DIM}px."
                )
            rgb = img.convert("RGB")
            arr = np.asarray(rgb, dtype=np.uint8)
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise ValueError("Unsupported or corrupted image file.") from exc

    return cv2.cvtColor(arr, cv2.COLOR_RGB2BGR)


def _evaluate_roi_quality(gray_roi: np.ndarray) -> tuple[float, float, float]:
    blur_var = float(cv2.Laplacian(gray_roi, cv2.CV_64F).var())
    brightness = float(np.mean(gray_roi))
    blur_score = min(1.0, blur_var / 100.0)
    bright_penalty = abs(brightness - 130.0) / 130.0
    bright_score = max(0.0, 1.0 - bright_penalty)
    quality = round(0.6 * blur_score + 0.4 * bright_score, 4)
    return blur_var, brightness, quality


def detect_faces(bgr: np.ndarray, max_faces: int = 12) -> list[DetectedFace]:
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    gray_eq = cv2.equalizeHist(gray)
    rects = _CASCADE.detectMultiScale(
        gray_eq,
        scaleFactor=1.1,
        minNeighbors=5,
        minSize=(48, 48),
    )

    if len(rects) == 0:
        return []

    sorted_rects = sorted(rects, key=lambda r: int(r[0]))[:max_faces]
    results: list[DetectedFace] = []
    for (x, y, w, h) in sorted_rects:
        roi = gray[int(y) : int(y + h), int(x) : int(x + w)]
        blur_var, brightness, quality = _evaluate_roi_quality(roi)
        results.append(
            DetectedFace(
                x=int(x),
                y=int(y),
                w=int(w),
                h=int(h),
                blur_variance=round(blur_var, 2),
                brightness=round(brightness, 2),
                quality_score=quality,
            )
        )
    return results


def _compute_lbp_grid(roi: np.ndarray, grid_x: int = 4, grid_y: int = 4) -> np.ndarray:
    center = roi[1:-1, 1:-1]
    codes = np.zeros_like(center, dtype=np.uint8)
    neighbors = [
        roi[0:-2, 0:-2],
        roi[0:-2, 1:-1],
        roi[0:-2, 2:],
        roi[1:-1, 2:],
        roi[2:, 2:],
        roi[2:, 1:-1],
        roi[2:, 0:-2],
        roi[1:-1, 0:-2],
    ]
    for idx, nb in enumerate(neighbors):
        codes |= ((nb >= center).astype(np.uint8) << idx)

    h, w = codes.shape
    cell_h, cell_w = h // grid_y, w // grid_x
    histograms: list[np.ndarray] = []
    for gy in range(grid_y):
        for gx in range(grid_x):
            cell = codes[gy * cell_h : (gy + 1) * cell_h, gx * cell_w : (gx + 1) * cell_w]
            hist, _ = np.histogram(cell, bins=32, range=(0, 256))
            hist_f = hist.astype(np.float32)
            norm = float(np.linalg.norm(hist_f))
            if norm > 0:
                hist_f /= norm
            histograms.append(hist_f)
    vec = np.concatenate(histograms)
    norm = float(np.linalg.norm(vec))
    return vec / norm if norm > 0 else vec


def _compute_hog_vector(roi: np.ndarray) -> np.ndarray:
    hog = cv2.HOGDescriptor(
        _winSize=(128, 128),
        _blockSize=(32, 32),
        _blockStride=(32, 32),
        _cellSize=(16, 16),
        _nbins=9,
    )
    vec = hog.compute(roi).flatten().astype(np.float32)
    norm = float(np.linalg.norm(vec))
    return vec / norm if norm > 0 else vec


def extract_embedding(bgr: np.ndarray, face: DetectedFace) -> np.ndarray:
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    roi = gray[face.y : face.y + face.h, face.x : face.x + face.w]
    resized = cv2.resize(roi, (128, 128), interpolation=cv2.INTER_AREA)
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    norm_roi = clahe.apply(resized)

    lbp_vec = _compute_lbp_grid(norm_roi)
    hog_vec = _compute_hog_vector(norm_roi)
    tiny = cv2.resize(norm_roi, (16, 16), interpolation=cv2.INTER_AREA).flatten().astype(
        np.float32
    )
    tiny_norm = float(np.linalg.norm(tiny))
    if tiny_norm > 0:
        tiny /= tiny_norm

    composite = np.concatenate([0.45 * lbp_vec, 0.40 * hog_vec, 0.15 * tiny])
    final_norm = float(np.linalg.norm(composite))
    return composite / final_norm if final_norm > 0 else composite


def cosine_similarity(a: np.ndarray, b: np.ndarray) -> float:
    if a.shape != b.shape:
        return 0.0
    denom = float(np.linalg.norm(a) * np.linalg.norm(b))
    if denom == 0.0:
        return 0.0
    return float(np.dot(a, b) / denom)


def inspect_frame_quality(
    frame_b64: str, settings: Settings, allow_multiple: bool = False
) -> dict[str, Any]:
    bgr = decode_base64_image(frame_b64)
    faces = detect_faces(bgr)
    issues: list[str] = []

    if len(faces) == 0:
        issues.append("No face detected. Center your face in good lighting.")
    elif not allow_multiple and len(faces) > 1:
        issues.append("Multiple faces detected. Ensure only one person is in frame.")
    else:
        primary = faces[0]
        if primary.blur_variance < settings.min_blur_variance:
            issues.append("Image is too blurry. Hold still and ensure camera focus.")
        if primary.brightness < settings.min_brightness:
            issues.append("Lighting is too dark. Move to a brighter area.")
        elif primary.brightness > settings.max_brightness:
            issues.append("Image is overexposed. Reduce direct glare.")

    return {
        "valid": len(issues) == 0,
        "face_count": len(faces),
        "issues": issues,
        "faces": [
            {
                "x": f.x,
                "y": f.y,
                "w": f.w,
                "h": f.h,
                "blur_variance": f.blur_variance,
                "brightness": f.brightness,
                "quality_score": f.quality_score,
            }
            for f in faces
        ],
    }


def enroll_from_frames(frames_b64: list[str], settings: Settings) -> dict[str, Any]:
    if not (1 <= len(frames_b64) <= 5):
        raise ValueError("Provide between 1 and 5 enrollment frames.")

    embeddings: list[np.ndarray] = []
    qualities: list[float] = []

    for idx, frame_b64 in enumerate(frames_b64):
        bgr = decode_base64_image(frame_b64)
        faces = detect_faces(bgr)
        if len(faces) != 1:
            raise ValueError(
                f"Sample {idx + 1} must contain exactly one clear face (found {len(faces)})."
            )
        face = faces[0]
        if face.blur_variance < settings.min_blur_variance:
            raise ValueError(f"Sample {idx + 1} is too blurry for biometric enrollment.")
        if face.brightness < settings.min_brightness or face.brightness > settings.max_brightness:
            raise ValueError(f"Sample {idx + 1} has unsuitable lighting for enrollment.")

        embeddings.append(extract_embedding(bgr, face))
        qualities.append(face.quality_score)

    # Verify multi-sample consistency
    for i in range(len(embeddings)):
        for j in range(i + 1, len(embeddings)):
            sim = cosine_similarity(embeddings[i], embeddings[j])
            if sim < settings.min_enroll_consistency:
                raise ValueError(
                    "Enrollment samples are inconsistent. Capture frames of the same person facing forward."
                )

    mean_vec = np.mean(np.stack(embeddings, axis=0), axis=0).astype(np.float32)
    norm = float(np.linalg.norm(mean_vec))
    if norm > 0:
        mean_vec /= norm

    payload = {
        "algorithm_version": settings.algorithm_version,
        "vector": [round(float(v), 6) for v in mean_vec.tolist()],
    }
    fernet_key = settings.resolve_fernet_key()
    encrypted_template, template_hash = encrypt_embedding_payload(payload, fernet_key)

    return {
        "encrypted_template": encrypted_template,
        "template_hash": template_hash,
        "algorithm_version": settings.algorithm_version,
        "samples_count": len(embeddings),
        "quality_score": round(float(np.mean(qualities)), 4),
    }


def recognize_from_frame(
    frame_b64: str,
    candidates: list[dict[str, str]],
    settings: Settings,
    multi_face: bool = False,
) -> dict[str, Any]:
    bgr = decode_base64_image(frame_b64)
    faces = detect_faces(bgr, max_faces=12 if multi_face else 2)

    if len(faces) == 0:
        return {"face_count": 0, "matches": [], "message": "No face detected in frame."}

    if not multi_face and len(faces) > 1:
        return {
            "face_count": len(faces),
            "matches": [],
            "message": "Multiple faces detected in single-person capture mode.",
        }

    fernet_key = settings.resolve_fernet_key()
    candidate_vectors: list[tuple[str, np.ndarray]] = []
    for cand in candidates:
        try:
            payload = decrypt_embedding_payload(
                cand["encrypted_template"],
                fernet_key,
                expected_hash=cand.get("template_hash"),
            )
            if payload.get("algorithm_version") != settings.algorithm_version:
                continue
            vec = np.asarray(payload["vector"], dtype=np.float32)
            candidate_vectors.append((cand["user_id"], vec))
        except ValueError:
            # Skip corrupted/unreadable candidate safely without failing whole scan
            continue

    raw_matches: list[dict[str, Any]] = []
    for face in faces:
        if face.blur_variance < settings.min_blur_variance:
            raw_matches.append(
                {
                    "bbox": {"x": face.x, "y": face.y, "w": face.w, "h": face.h},
                    "decision": "low_quality",
                    "user_id": None,
                    "confidence": 0.0,
                    "margin": 0.0,
                }
            )
            continue

        probe = extract_embedding(bgr, face)
        scored = [
            (uid, cosine_similarity(probe, vec)) for uid, vec in candidate_vectors
        ]
        scored.sort(key=lambda item: item[1], reverse=True)

        if not scored:
            raw_matches.append(
                {
                    "bbox": {"x": face.x, "y": face.y, "w": face.w, "h": face.h},
                    "decision": "unrecognized",
                    "user_id": None,
                    "confidence": 0.0,
                    "margin": 0.0,
                }
            )
            continue

        best_uid, best_score = scored[0]
        second_score = scored[1][1] if len(scored) > 1 else 0.0
        margin = best_score - second_score

        if best_score >= settings.auto_match_threshold and (
            len(scored) == 1 or margin >= settings.min_margin
        ):
            decision = "auto_matched"
            matched_uid: str | None = best_uid
        elif best_score >= settings.review_threshold:
            decision = "needs_verification"
            matched_uid = best_uid
        else:
            decision = "unrecognized"
            matched_uid = None

        raw_matches.append(
            {
                "bbox": {"x": face.x, "y": face.y, "w": face.w, "h": face.h},
                "decision": decision,
                "user_id": matched_uid,
                "confidence": round(best_score, 4),
                "margin": round(margin, 4),
            }
        )

    # Deduplicate candidate claims in multi-face mode (strongest confidence keeps match)
    if multi_face:
        best_by_user: dict[str, int] = {}
        for idx, m in enumerate(raw_matches):
            uid = m["user_id"]
            if not uid:
                continue
            prev_idx = best_by_user.get(uid)
            if prev_idx is None:
                best_by_user[uid] = idx
            elif m["confidence"] > raw_matches[prev_idx]["confidence"]:
                raw_matches[prev_idx]["decision"] = "unrecognized"
                raw_matches[prev_idx]["user_id"] = None
                best_by_user[uid] = idx
            else:
                m["decision"] = "unrecognized"
                m["user_id"] = None

    return {
        "face_count": len(faces),
        "matches": raw_matches,
        "message": "Recognition completed.",
    }
