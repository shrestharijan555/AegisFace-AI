from __future__ import annotations

import logging
from fastapi import Depends, FastAPI, HTTPException, Request, status

from app.config import Settings, get_settings
from app.cv_pipeline import (
    enroll_from_frames,
    inspect_frame_quality,
    recognize_from_frame,
)
from app.schemas import DetectRequest, EnrollRequest, RecognizeRequest
from app.security import verify_hmac_signature

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger("aegisface.recognition")

app = FastAPI(
    title="AegisFace AI Facial Recognition Service",
    version="1.0.0",
    docs_url=None,
    redoc_url=None,
)


async def verify_service_auth(
    request: Request,
    settings: Settings = Depends(get_settings),
) -> None:
    content_length = request.headers.get("content-length")
    if content_length is not None:
        try:
            parsed_length = int(content_length)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid Content-Length header.",
            ) from exc
        if parsed_length > settings.max_request_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail="Request payload exceeds maximum allowed size.",
            )

    raw_body = await request.body()
    if len(raw_body) > settings.max_request_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Request payload exceeds maximum allowed size.",
        )

    ts = request.headers.get("x-aegis-timestamp")
    sig = request.headers.get("x-aegis-signature")
    secret = settings.resolve_shared_secret()

    if not verify_hmac_signature(
        ts, sig, raw_body, secret, settings.replay_window_seconds
    ):
        logger.warning("Rejected unauthorized biometric service request.")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized service request.",
        )


@app.get("/health")
def health_check(settings: Settings = Depends(get_settings)) -> dict[str, object]:
    return {
        "status": "ok",
        "service": "aegisface-recognition-service",
        "algorithm_version": settings.algorithm_version,
        "thresholds": {
            "auto_match": settings.auto_match_threshold,
            "review": settings.review_threshold,
            "min_margin": settings.min_margin,
        },
    }


@app.post("/v1/detect", dependencies=[Depends(verify_service_auth)])
def detect_endpoint(
    payload: DetectRequest,
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    try:
        return inspect_frame_quality(
            payload.frame_base64,
            settings=settings,
            allow_multiple=payload.allow_multiple,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/v1/enroll", dependencies=[Depends(verify_service_auth)])
def enroll_endpoint(
    payload: EnrollRequest,
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    try:
        return enroll_from_frames(payload.frames_base64, settings=settings)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/v1/recognize", dependencies=[Depends(verify_service_auth)])
def recognize_endpoint(
    payload: RecognizeRequest,
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    try:
        candidates = [c.model_dump() for c in payload.candidates]
        return recognize_from_frame(
            payload.frame_base64,
            candidates=candidates,
            settings=settings,
            multi_face=payload.multi_face,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
