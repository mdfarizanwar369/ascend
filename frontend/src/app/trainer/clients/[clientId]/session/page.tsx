import { RoleGate } from "@/components/RoleGate";
import { TrainerSessionCaptureClient } from "@/components/trainer/TrainerSessionCaptureClient";

export default async function TrainerSessionPage({ params, searchParams }: {
  params: Promise<{ clientId: string }>;
  searchParams: Promise<{ bookingId?: string | string[] }>;
}) {
  const [{ clientId }, query] = await Promise.all([params, searchParams]);
  const bookingId = typeof query.bookingId === "string" ? query.bookingId : undefined;
  return <RoleGate allowedRoles={["trainer"]} fallbackTitle="Trainer access only" fallbackMessage="Use a trainer account to record sessions for your assigned clients." requiredPlan="trainer_pro" planFeature="Trainer session capture"><TrainerSessionCaptureClient key={clientId} clientId={clientId} bookingId={bookingId} /></RoleGate>;
}
