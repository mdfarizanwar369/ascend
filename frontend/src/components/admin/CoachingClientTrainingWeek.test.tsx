import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { summarizeTrainingCoverage, type TrainingWeekSession } from "@ascend/shared";
import { getCoachingClientTrainingDetail, getCoachingClientTrainingWeek } from "@/lib/ascendApi";
import { CoachingClientTrainingWeekView } from "./CoachingClientTrainingWeek";

vi.mock("@/lib/ascendApi", () => ({
  getCoachingClientTrainingWeek: vi.fn(), getCoachingClientTrainingDetail: vi.fn(),
}));
vi.mock("@/components/training3d/TrainingCoverage3D", () => ({
  TrainingCoverage3D: ({ counts, activityCounts }: { counts: { quads: number }; activityCounts: { adductors: number } }) =>
    <span>Body {counts.quads} squat sets, {activityCounts.adductors} swims</span>,
}));

const day = "2026-12-28";
const period = { weekStart: day, currentWeekStart: day };
const swim: TrainingWeekSession = { id: "swim", day, title: "Swimming · Breaststroke", exercises: [],
  activity: { minutes: null, muscles: ["adductors", "quads"], volume: { unit: "lap", value: 10 } } };
const gym: TrainingWeekSession = { id: "gym", day, title: "Leg day",
  exercises: [{ name: "Squat", sets: 4, muscles: ["quads"] }] };

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
});

it.each([true, false])("opens the client's activity from the wall with lifting present = %s", async mixed => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const sessions = mixed ? [swim, gym] : [swim];
  const client = { id: "a", name: "Avery", ...summarizeTrainingCoverage(sessions), truncated: false,
    workouts: mixed ? 1 : 0, latestWorkoutDay: mixed ? day : null, latestTrainingDay: day,
    activityNames: [swim.title], moreActivityNames: 0 };
  vi.mocked(getCoachingClientTrainingWeek).mockResolvedValue({ ...period, page: 1, hasMore: false, clients: [client] });
  vi.mocked(getCoachingClientTrainingDetail).mockResolvedValue({
    ...period, timezone: "Asia/Kuala_Lumpur", truncated: false, clientName: client.name, sessions,
  });
  render(<CoachingClientTrainingWeekView gymId="central" />);
  const card = await screen.findByRole("button", { name: "View Avery in 3D" });
  expect(within(card).getByText(swim.title)).toBeInTheDocument();
  expect(card).toHaveAccessibleDescription(/1 activity/);
  fireEvent.click(card);
  expect(await screen.findByRole("heading", { name: swim.title })).toBeInTheDocument();
  expect(screen.getByText(/10 laps ·/, { selector: "p" })).toBeInTheDocument();
  expect(getCoachingClientTrainingDetail).toHaveBeenCalledWith("a", { gymId: "central", weekStart: day }, expect.any(AbortSignal));
  if (mixed) {
    expect(screen.getByText("Body 4 squat sets, 1 swims")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Show activity on body"), { target: { value: "swim" } });
    expect(screen.queryByText("Leg day")).toBeNull();
  }
  expect(screen.getByText("Body 0 squat sets, 1 swims")).toBeInTheDocument();
  expect(screen.getByText("Laps")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /^Tue,/ }));
  expect(screen.getByText("Body 0 squat sets, 0 swims")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Week" }));
  expect(screen.getByText(mixed ? "Logged training" : "Logged activities")).toBeInTheDocument();
});
