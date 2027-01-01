import { CoachHubClient } from "@/components/coach/CoachHubClient";

export default async function CoachPage({
  searchParams
}: {
  searchParams?: Promise<{ workout?: string; compareExercise?: string; compareStep?: string }>;
}) {
  const params = searchParams ? await searchParams : {};
  return <CoachHubClient openWorkout={params.workout === "1"}
    compareExercise={typeof params.compareExercise === "string" ? params.compareExercise : undefined}
    compareStep={typeof params.compareStep === "string" && /^\d{1,3}$/.test(params.compareStep) ? Number(params.compareStep) : undefined} />;
}
