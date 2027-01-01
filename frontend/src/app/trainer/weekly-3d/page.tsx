import type { Metadata } from "next";
import { AppShell } from "@/components/AppShell";
import { RoleGate } from "@/components/RoleGate";
import { CoachingOverviewClient } from "@/components/admin/CoachingOverviewClient";

export const metadata: Metadata = { title: "Weekly 3D preview", robots: { index: false, follow: false } };

export default function TrainerWeekly3DPage() {
  return (
    <AppShell active="trainer" returnHref="/trainer?view=clients">
      <RoleGate allowedRoles={["trainer", "owner", "admin"]} requirePlatformOwner
        fallbackTitle="Owner preview only"
        fallbackMessage="This preview is unavailable for this account.">
        <CoachingOverviewClient weeklyOnly />
      </RoleGate>
    </AppShell>
  );
}
