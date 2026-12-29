import { env } from "../config/env";

export function canReadAdaptiveProgramme(userId: string, isPlatformOwner = false) {
  return env.ZOE_BEGINNER_PROGRAMME_SCHEMA && (
    isPlatformOwner && env.ZOE_BEGINNER_PROGRAMME_OWNER_PILOT ||
    (env.ZOE_ADAPTIVE_PROGRAMME_MEMBER_IDS ?? "").split(",").some(id => id.trim() === userId)
  );
}

export function adaptiveProgrammeAvailable(userId: string, isPlatformOwner = false) {
  return canReadAdaptiveProgramme(userId, isPlatformOwner) && env.ZOE_ADAPTIVE_PROGRAMME_PILOT && env.AI_PROVIDER === "gemini";
}
