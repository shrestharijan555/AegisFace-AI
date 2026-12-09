import { NextResponse } from "next/server";
import { siteConfig } from "@/config/site";
import { env } from "@/config/env";

export async function GET() {
  return NextResponse.json(
    {
      status: "ok",
      application: siteConfig.name,
      institution: siteConfig.institution,
      timezone: env.APP_TIMEZONE,
      timestamp: new Date().toISOString(),
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
