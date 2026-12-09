# AegisFace AI — Smart Facial Recognition & Attendance Management System

**Institution:** Shree Ratna Rajya Laxmi Secondary School

## Architecture Overview

AegisFace AI consists of two decoupled services:

1. **Main Web Application (`/`)**: Next.js 16 (App Router), React 19, TypeScript (strict), Tailwind CSS v4, Drizzle ORM, Supabase (PostgreSQL, Auth, Storage, Realtime), Zod, Lucide React, and CVA.
2. **Facial Recognition Service (`/face-service`)**: Independent Python 3.11+ FastAPI microservice powered by OpenCV, NumPy, Pillow, and Cryptography for stateless face detection, quality validation, enrollment, and recognition.

## Local Development

```bash
cp .env.example .env.local
npm install
npm run dev
```

## Verification Commands

```bash
npm run typecheck
npm run lint
npm test
npm run build
```
