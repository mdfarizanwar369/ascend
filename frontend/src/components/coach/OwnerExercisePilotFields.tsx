import { ownerExerciseEquipment, type OwnerExercisePilotSetup } from "@ascend/shared";
import { useState } from "react";

export function OwnerExercisePilotFields({ value, onChange, showExperience = true }: {
  value?: OwnerExercisePilotSetup;
  onChange: (value?: OwnerExercisePilotSetup) => void;
  showExperience?: boolean;
}) {
  const [search, setSearch] = useState("");
  const equipmentOptions = ownerExerciseEquipment.filter(([, label]) =>
    label.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <fieldset className="space-y-2 rounded-xl border border-line px-3 py-2 text-sm text-zinc-200">
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" checked={value !== undefined} onChange={event => {
          setSearch("");
          onChange(event.target.checked ? { equipment: [], experience: "new" } : undefined);
        }} />
        Include exercises from the expanded library
      </label>
      {value ? <>
        {showExperience ? <label className="block">Training experience
          <select className="ascend-field mt-1 w-full rounded-lg px-3 py-2 text-base text-white"
            value={value.experience}
            onChange={event => onChange({ ...value, experience: event.target.value === "comfortable" ? "comfortable" : "new" })}>
            <option value="new">New to these exercises</option>
            <option value="comfortable">Comfortable with these exercises</option>
          </select>
        </label> : null}
        <details>
          <summary className="cursor-pointer py-2 font-medium">Equipment for the new exercises</summary>
          <label className="block text-sm text-zinc-300">Find equipment
            <input type="search" value={search} onChange={event => setSearch(event.target.value)}
              className="ascend-field mt-1 min-h-11 w-full rounded-lg px-3 text-base text-white" />
          </label>
          <p className="mt-2 text-xs text-zinc-400">{value.equipment.length} selected</p>
          {equipmentOptions.length === 0 ? <p className="py-3 text-sm text-zinc-400">No matching equipment.</p> : null}
          {equipmentOptions.map(([id, label]) => (
            <label key={id} className="flex min-h-11 items-center gap-2">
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
