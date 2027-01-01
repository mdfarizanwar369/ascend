import type { Metadata } from "next";
import { AppShell } from "@/components/AppShell";
import { RoleGate } from "@/components/RoleGate";
import { ClientProfileTrainingWeek } from "@/components/training3d/ClientProfileTrainingWeek";

export const metadata: Metadata = { title: "Client Weekly 3D", robots: { index: false, follow: false } };

export default async function ClientWeekly3DPage({ params }: { params: Promise<{ clientId: string }> }) {
  const { clientId } = await params;
  return (
    <AppShell active="trainer" returnHref={`/trainer/clients/${encodeURIComponent(clientId)}`}>
      <RoleGate allowedRoles={["trainer", "owner", "admin"]} requirePlatformOwner
        fallbackTitle="Owner preview only" fallbackMessage="This preview is unavailable for this account.">
        <ClientProfileTrainingWeek key={clientId} clientId={clientId} />
      </RoleGate>
    </AppShell>
  );
}
