import { redirect } from "next/navigation";
import { getRoleDashboardPath, requireAuthUser } from "@/lib/auth/session";

export default async function DashboardIndexPage() {
  const { appUser } = await requireAuthUser();
  redirect(getRoleDashboardPath(appUser.role));
}
