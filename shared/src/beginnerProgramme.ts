import type { OwnerExerciseEquipment } from "./ownerExercisePilot";

export type AdaptiveProgrammeSetup = {
  sessionsPerWeek: 1 | 2 | 3 | 4;
  goal: "fat_loss" | "muscle_gain" | "strength" | "general_fitness";
  timeAvailable: "20" | "30" | "45" | "60";
  equipment: "Full Gym" | "Dumbbells at Gym";
  experience: "new" | "comfortable";
  ownerExerciseEquipment?: OwnerExerciseEquipment[];
};

export type AdaptiveProgrammeProgress = {
  week: number;
  totalWeeks: number;
  finished: boolean;
  sessionsPerWeek: number;
  nextSession: string;
  goal: AdaptiveProgrammeSetup["goal"];
  sessions: Array<{ title: string; exercises: string[]; minutes: number }>;
  comparisons: Array<{ exercise: string; first: string; latest: string }>;
};

export type AdaptiveExerciseTarget = {
  exercise: string;
  lastLogged: string;
  reason: string;
  loadTarget?: string;
};

export type BeginnerProgrammeStage = "foundation" | "consistency" | "progress";
export type BeginnerProgrammeSetup = {
  location: "gym" | "home" | "hotel" | "outdoors";
  timeAvailable: "20" | "30" | "45" | "60";
  goal: "fat_loss" | "muscle_gain" | "strength" | "general_fitness" | "recovery" | "mobility";
  equipment: string;
};

export type BeginnerProgrammeSummary = {
  id: string;
  status: "active" | "paused" | "ended";
  completedSessions: number;
  nextSessionNumber: number;
  stage: BeginnerProgrammeStage;
  stageLabel: string;
  nextSessionKind: "A" | "B";
  note: string;
  lastSetup: BeginnerProgrammeSetup | null;
  anchorExercises: string[];
  lastCompletedAt: string | null;
  adaptive?: AdaptiveProgrammeProgress;
};

export type BeginnerProgrammePrescription = {
  programmeId: string;
  sessionNumber: number;
  sessionKind: "A" | "B";
  stage: BeginnerProgrammeStage;
  stageLabel: string;
  note: string;
  coreExerciseIndexes: number[];
  supplementary: boolean;
  adaptive?: { week: number; targets: AdaptiveExerciseTarget[] };
};
