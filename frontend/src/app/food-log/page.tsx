import { FoodLogClient } from "@/components/food/FoodLogClient";

export default async function FoodLogPage({
  searchParams
}: {
  searchParams?: Promise<{ view?: string; meal?: string; entry?: string }>;
}) {
  const params = searchParams ? await searchParams : {};
  const meal = params.meal === "breakfast" || params.meal === "dinner" ? params.meal : "lunch";
  const entry = params.entry === "manual" || params.entry === "describe" || params.entry === "photo" ? params.entry : undefined;
  return <FoodLogClient key={entry} initialEntry={entry} initialView={params?.view === "history" ? "history" : "log"} initialMeal={meal} />;
}
