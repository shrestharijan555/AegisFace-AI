from __future__ import annotations

from typing import Optional
from pydantic import BaseModel, Field


class DetectRequest(BaseModel):
    frame_base64: str = Field(..., min_length=16)
    allow_multiple: bool = False


class EnrollRequest(BaseModel):
    frames_base64: list[str] = Field(..., min_length=1, max_length=5)


class CandidateTemplate(BaseModel):
    user_id: str = Field(..., min_length=1)
    encrypted_template: str = Field(..., min_length=10)
    template_hash: Optional[str] = None


class RecognizeRequest(BaseModel):
    frame_base64: str = Field(..., min_length=16)
    multi_face: bool = False
    candidates: list[CandidateTemplate] = Field(default_factory=list)
