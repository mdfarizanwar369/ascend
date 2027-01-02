import { activityUnits, explicitActivityMinutes, type ActivityVolume, type createActivityLibrary } from "@ascend/shared";

type Library = ReturnType<typeof createActivityLibrary>;

export type ActivityDraft = {
  activityType: string;
  customActivity: string;
  durationMinutes: string;
  volumeValue: string;
  volumeUnit: ActivityVolume["unit"];
};

export function activityDraft(library: Library, label: string, minutes = "", volume?: ActivityVolume): ActivityDraft {
  const match = library.resolveTrainingActivity(label);
  return {
    activityType: match?.label ?? label,
    customActivity: "",
    durationMinutes: minutes,
    volumeValue: volume ? String(volume.value) : "",
    volumeUnit: volume?.unit ?? (match && activityUnits(match)[0]) ?? "km"
  };
}

// Build a fresh draft from the whole sentence. Deleted quantities must never survive a correction.
export function readActivityDraft(library: Library, text: string) {
  const match = library.activityDetailsFromText(text);
  const strength = /\b(?:strength training|weight training|lifted weights|weightlifting|resistance training)\b/i.test(text);
  const group = /\b(?:group class|fitness class)\b/i.test(text);
  if ((match && (strength || group)) || (strength && group) || (!match && library.needsActivityReview(text))) {
    return { details: activityDraft(library, ""), review: true };
  }
  if (match) return {
    details: activityDraft(library, match.activity.label, String(match.minutes ?? ""), match.volume),
    review: false
  };
  const label = strength ? "Strength training" : group ? "Group class" : "";
  return { details: activityDraft(library, label, String(explicitActivityMinutes(text) ?? "")), review: false };
}
