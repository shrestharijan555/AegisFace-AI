import { eq } from "drizzle-orm";
import { db } from "@/db";
import { userProfiles } from "@/db/schema";
import { requireAuthUser } from "@/lib/auth/session";
import { PageHeader } from "@/components/layout/page-header";
import { ProfileForm } from "@/components/profile/profile-form";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default async function ProfilePage() {
  const { appUser } = await requireAuthUser();

  let profileData = {
    phone: "",
    bio: "",
    address: "",
    emergencyContactName: "",
    emergencyContactPhone: "",
  };

  try {
    const row = await db.query.userProfiles.findFirst({
      where: eq(userProfiles.userId, appUser.id),
    });
    if (row) {
      profileData = {
        phone: row.phone ?? "",
        bio: row.bio ?? "",
        address: row.address ?? "",
        emergencyContactName: row.emergencyContactName ?? "",
        emergencyContactPhone: row.emergencyContactPhone ?? "",
      };
    }
  } catch {
    // Fallback to blank profile values
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Profile"
        description="Manage your personal details and profile photo"
        breadcrumbs={[
          { label: "Dashboard", href: `/dashboard/${appUser.role}` },
          { label: "Profile" },
        ]}
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Personal Information</CardTitle>
          <CardDescription>
            Role and account status are governed by school administration
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ProfileForm
            initialData={{
              fullName: appUser.fullName,
              email: appUser.email,
              role: appUser.role,
              ...profileData,
            }}
          />
        </CardContent>
      </Card>
    </div>
  );
}
