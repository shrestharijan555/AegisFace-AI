# AegisFace AI — Facial Recognition Service

Dedicated Python 3.11+ FastAPI microservice responsible for:

- Camera frame validation & face detection (OpenCV)
- Image quality & liveness/anti-spoofing checks
- Multi-sample biometric template generation & Fernet encryption
- Scoped single-face and multi-face recognition

> **Architectural Boundary:** This service never manages user accounts, attendance policies, or database state directly. All authorization, consent checks, and attendance updates are enforced by the Next.js application.
