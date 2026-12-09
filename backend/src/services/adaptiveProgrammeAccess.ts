import { env } from "../config/env";

export function canReadAdaptiveProgramme(userId: string) {
  return env.ZOE_BEGINNER_PROGRAMME_SCHEMA && (env.ZOE_ADAPTIVE_PROGRAMME_MEMBER_IDS ?? "")
    .split(",").some(id => id.trim() === userId);
}

export function adaptiveProgrammeAvailable(userId: string) {
  return canReadAdaptiveProgramme(userId) && env.ZOE_ADAPTIVE_PROGRAMME_PILOT && env.AI_PROVIDER === "gemini";
}
