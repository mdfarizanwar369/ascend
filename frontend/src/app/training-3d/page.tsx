import type { Metadata } from "next";
import { Training3DGate } from "@/components/training3d/Training3DGate";

export const metadata: Metadata = { title: "Training preview", robots: { index: false, follow: false } };

export default async function Training3DPage({ searchParams }: {
  searchParams: Promise<{ view?: string; exercise?: string; workout?: string; from?: string; preview?: string }>;
}) {
  const { view, exercise, workout, from, preview } = await searchParams;
  return <Training3DGate view={view === "compare" || view === "squat" ? "compare" : "week"}
    initialExerciseId={view === "squat" ? "bodyweight-squat" : exercise}
    workoutId={typeof workout === "string" ? workout : undefined}
    workoutOrigin={from === "coach" || from === "log" ? from : undefined}
    emptyPreview={preview === "empty"} />;
}
