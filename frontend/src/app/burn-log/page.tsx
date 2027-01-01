import { BurnLogClient } from "@/components/tracking/BurnLogClient";

export default async function BurnLogPage({ searchParams }: { searchParams?: Promise<{ schedule?: string; mode?: string }> }) {
  const params = await searchParams;
  return <BurnLogClient scheduleId={params?.schedule} initialDetailed={params?.mode === "detailed"} />;
}
