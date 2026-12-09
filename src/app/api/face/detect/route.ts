import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { USER_ROLES } from "@/config/roles";
import { assertRole, AuthorizationError } from "@/lib/auth/session";
import { detectFaceFrame, FaceServiceError } from "@/lib/face-client/client";
import { checkRateLimit } from "@/lib/security/rate-limit";

export const maxDuration = 60;

const detectBodySchema = z.object({
  frameBase64: z.string().min(32).max(4_000_000),
  allowMultiple: z.boolean().optional().default(false),
});

export async function POST(request: NextRequest) {
  try {
    const session = await assertRole([USER_ROLES.ADMIN, USER_ROLES.TEACHER]);

    const rl = checkRateLimit(`face:detect:${session.appUser.id}`, 90, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many detection requests. Please slow down." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = detectBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid frame payload." }, { status: 400 });
    }

    const result = await detectFaceFrame(
      parsed.data.frameBase64,
      parsed.data.allowMultiple
    );

    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    if (error instanceof FaceServiceError) {
      return NextResponse.json(
        { error: error.message, errorKind: error.kind },
        { status: error.statusCode }
      );
    }
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Facial recognition service is currently unavailable.",
      },
      { status: 503 }
    );
  }
}
