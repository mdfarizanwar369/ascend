import { ownerExerciseEquipment, type OwnerExercisePilotSetup } from "@ascend/shared";

export function OwnerExercisePilotFields({ value, onChange, showExperience = true }: {
  value?: OwnerExercisePilotSetup;
  onChange: (value?: OwnerExercisePilotSetup) => void;
  showExperience?: boolean;
}) {
  return (
    <fieldset className="space-y-2 rounded-xl border border-line px-3 py-2 text-sm text-zinc-200">
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" checked={value !== undefined}
          onChange={event => onChange(event.target.checked ? { equipment: [], experience: "new" } : undefined)} />
        Include new exercises in the owner pilot
      </label>
      {value ? <>
        {showExperience ? <label className="block">Lifting experience
          <select className="ascend-field mt-1 w-full rounded-lg px-3 py-2 text-base text-white"
            value={value.experience}
            onChange={event => onChange({ ...value, experience: event.target.value === "comfortable" ? "comfortable" : "new" })}>
            <option value="new">New to these lifts</option>
            <option value="comfortable">Comfortable with these lifts</option>
          </select>
        </label> : null}
        <details>
          <summary className="cursor-pointer py-2 font-medium">Equipment for the new exercises</summary>
          <p className="text-xs text-zinc-400">Select the equipment you can use for this workout.</p>
          {ownerExerciseEquipment.map(([id, label]) => (
            <label key={id} className="flex min-h-10 items-center gap-2">
              <input type="checkbox" checked={value.equipment.includes(id)}
                onChange={event => onChange({ ...value, equipment: event.target.checked
                  ? [...value.equipment, id] : value.equipment.filter(item => item !== id) })} />
              {label}
            </label>
          ))}
        </details>
      </> : null}
    </fieldset>
  );
}
