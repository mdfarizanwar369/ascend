import { Library, type Sex } from "@/vendor/talktofit/asset";
import pilotCatalog from "@/vendor/talktofit/pilotCatalog.json";

export type Exercise3DId = keyof typeof pilotCatalog;
export const exercise3DAssetRoot = "/exercise-visuals/talktofit-v2.2.4";
export const exercise3DLibrary = new Library(exercise3DAssetRoot, "webp");

export function prepareExercise3D(id: Exercise3DId, model: Sex = "male") {
  const { rig, equipment } = pilotCatalog[id].assets[model];
  // Start independent requests together. The player reuses these promises on tap.
  void Promise.all([
    exercise3DLibrary.clip(id, model),
    exercise3DLibrary.rig(rig),
    exercise3DLibrary.skin(model),
    ...equipment.map(name => exercise3DLibrary.equipment(name)),
  ]).catch(() => undefined);
  return import("@/vendor/talktofit");
}
