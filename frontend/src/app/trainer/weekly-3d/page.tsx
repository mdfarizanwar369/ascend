import type { Metadata } from "next";
import { AppShell } from "@/components/AppShell";
import { RoleGate } from "@/components/RoleGate";
import { CoachingOverviewClient } from "@/components/admin/CoachingOverviewClient";

export const metadata: Metadata = { title: "Gym Weekly 3D", robots: { index: false, follow: false } };

export default function TrainerWeekly3DPage() {
  return (
    <AppShell active="trainer" returnHref="/trainer?view=clients">
      <RoleGate allowedRoles={["trainer", "owner", "admin"]} requiredPlan="trainer_pro" planFeature="Gym Weekly 3D"
        fallbackTitle="Coaching access only"
        fallbackMessage="This feature is unavailable for this account.">
        <CoachingOverviewClient weeklyOnly />
      </RoleGate>
    </AppShell>
  );
}
