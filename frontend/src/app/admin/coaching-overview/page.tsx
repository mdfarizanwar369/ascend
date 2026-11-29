import { AppShell } from "@/components/AppShell";
import { RoleGate } from "@/components/RoleGate";
import { CoachingOverviewClient } from "@/components/admin/CoachingOverviewClient";

export default function OwnerCoachingOverviewPage() {
  return (
    <AppShell active="admin">
      <RoleGate
        allowedRoles={["admin", "owner"]}
        fallbackTitle="Business access only"
        fallbackMessage="Use an owner or admin login to view your gym's coaching overview."
      >
        <CoachingOverviewClient />
      </RoleGate>
    </AppShell>
  );
}
