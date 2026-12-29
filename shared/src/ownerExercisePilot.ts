import type { ExerciseVisual } from "./exerciseVisuals";
import { ownerExercisePriorityVisuals, talkToFitPoster as poster } from "./ownerExercisePriorityVisuals";

export { ownerExercisePriorityVisuals } from "./ownerExercisePriorityVisuals";

export const ownerExerciseEquipment = [
  ["adjustable_bench", "Flat and incline bench"],
  ["barbell", "Barbell and plates"],
  ["rack", "Squat rack with safeties"],
  ["bar_pad", "Hip-thrust bar pad"],
  ["pull_up_bar", "Pull-up bar"],
  ["cable_rope", "Cable station with rope"],
  ["cable_handle", "Cable station with single handle"],
  ["smith_machine", "Smith machine"],
  ["dip_bars", "Parallel dip bars"],
  ["hip_adduction", "Hip adduction machine"],
  ["ez_bar", "EZ bar"],
  ["preacher_bench", "Preacher bench"],
  ["trap_bar", "Trap bar and plates"],
  ["t_bar", "Chest-supported T-bar row"],
  ["kettlebell", "Kettlebell and space to swing"],
  ["carry_space", "Clear walking space"],
  ["stair_climber", "Stair climber"],
  ["belt_squat", "Belt squat station"],
  ["pendulum_squat", "Pendulum squat machine"],
  ["angled_leg_press", "45-degree leg press"],
  ["low_step", "Stable low step"],
  ["back_extension_bench", "45-degree back extension bench"],
  ["nordic_anchor", "Nordic curl anchor and knee pad"],
  ["sliders", "Towels or sliders and a smooth floor"],
  ["stability_ball", "Stability ball"],
  ["cable_ankle_cuff", "Low cable with ankle cuff"],
  ["mini_band", "Mini loop band"],
  ["upright_support", "Stable upright support or rail"],
  ["clear_wall", "Clear wall"],
  ["incline_chest_press", "Incline chest press machine"],
  ["lateral_raise_machine", "Lateral raise machine"],
  ["seated_cable_row", "Seated cable row station"],
  ["neutral_pulldown", "Lat pulldown with neutral-grip handle"],
  ["cable_straight_bar", "Cable with straight bar"],
  ["pull_up_band", "Pull-up assistance band and stable step"],
  ["cable_v_bar", "Cable with V-bar"],
  ["ab_crunch_machine", "Abdominal crunch machine"],
  ["captains_chair", "Captain’s chair"],
  ["incline_treadmill", "Incline treadmill"],
  ["treadmill", "Treadmill with safety clip"],
  ["jump_rope", "Jump rope and clearance"],
  ["air_bike", "Air bike"],
  ["spin_bike", "Spin bike"]
] as const;

export type OwnerExerciseEquipment = (typeof ownerExerciseEquipment)[number][0];
export type OwnerExercisePilotSetup = {
  equipment: OwnerExerciseEquipment[];
  experience: "new" | "comfortable";
};

export const exercise3DOwnerVisuals = [
  {
    id: "dumbbell-incline-bench-press",
    canonicalName: "Dumbbell Incline Bench Press",
    aliases: ["Incline Dumbbell Bench Press", "Incline Dumbbell Press", "Incline DB Bench Press", "Dumbbell Incline Press"],
    equipment: "Two dumbbells and an adjustable bench",
    movementPattern: "Incline press",
    targetMuscles: "Upper chest, front shoulders and triceps",
    images: poster("dumbbell-incline-bench-press"),
    instructions: "Set the bench to a low incline with your feet planted. Lower the dumbbells to either side of your upper chest, then press them up with control.",
    cue: "Keep your wrists over your elbows and your shoulders supported by the bench."
  },
  {
    id: "dumbbell-bulgarian-split-squat",
    canonicalName: "Dumbbell Bulgarian Split Squat",
    aliases: ["Dumbbell Bulgarian Split Squats", "DB Bulgarian Split Squat", "Dumbbell Rear-Foot-Elevated Split Squat", "Dumbbell Rear Foot Elevated Split Squat"],
    equipment: "Two dumbbells and a stable bench",
    movementPattern: "Rear-foot-elevated split squat",
    targetMuscles: "Quads and glutes",
    images: poster("dumbbell-bulgarian-split-squat"),
    instructions: "Hold the dumbbells at your sides and place one foot on the bench behind you. Bend your front knee to lower under control, then press through your front foot to stand. Repeat on the other side.",
    cue: "Keep your front foot planted and your knee tracking in the direction of your toes."
  },
  {
    id: "conventional-barbell-deadlift",
    canonicalName: "Conventional Barbell Deadlift",
    aliases: ["Barbell Deadlift", "Conventional Deadlift", "Conventional Barbell Deadlifts"],
    equipment: "Barbell and plates",
    movementPattern: "Deadlift from the floor",
    targetMuscles: "Glutes, hamstrings, quads and back",
    images: poster("barbell-deadlift"),
    instructions: "Start with the bar over your midfoot. Hinge at the hips, bend your knees, grip the bar and brace. Stand up with the bar close to your legs, then lower it back to the floor with control.",
    cue: "Finish standing tall with your ribs over your hips."
  },
  {
    id: "barbell-hip-thrust",
    canonicalName: "Barbell Hip Thrust",
    aliases: ["Barbell Hip Thrusts"],
    equipment: "Barbell, bar pad and stable bench",
    movementPattern: "Bench-supported hip extension",
    targetMuscles: "Glutes and hamstrings",
    images: poster("barbell-hip-thrust"),
    instructions: "Rest your upper back against the bench and position a padded bar over your hip crease. With feet flat, drive through your feet to lift your hips, pause, then lower with control.",
    cue: "Keep your ribs down and finish with your shoulders, hips and knees in line."
  },
  {
    id: "chin-up",
    canonicalName: "Chin-Up",
    aliases: ["Chin-Ups", "Chin Up", "Chin Ups", "Underhand Pull-Up", "Underhand Pull-Ups"],
    equipment: "Fixed pull-up bar",
    movementPattern: "Underhand vertical pull",
    targetMuscles: "Lats, biceps and upper back",
    images: poster("chin-ups"),
    instructions: "Grip the bar with your palms facing you. Pull until your chin clears the bar, then lower slowly until your arms are long.",
    cue: "Keep your legs quiet and your neck neutral."
  },
  {
    id: "cable-rope-triceps-pushdown",
    canonicalName: "Cable Rope Triceps Pushdown",
    aliases: ["Cable Rope Pushdown", "Cable Rope Tricep Pushdown", "Rope Triceps Pushdown", "Rope Tricep Pushdown", "Rope Pushdown"],
    equipment: "High cable pulley and rope attachment",
    movementPattern: "Cable elbow extension",
    targetMuscles: "Triceps",
    images: poster("cable-rope-pushdown"),
    instructions: "Hold both ends of the rope with your elbows bent and close to your sides. Straighten your arms down, then allow your elbows to bend as the rope returns.",
    cue: "Keep your upper arms still and your torso steady."
  },
  {
    id: "barbell-front-squat",
    canonicalName: "Barbell Front Squat",
    aliases: ["Barbell Front Squats"],
    equipment: "Barbell and squat rack",
    movementPattern: "Front-loaded squat",
    targetMuscles: "Quads, glutes and upper back",
    images: poster("front-squat"),
    instructions: "Rest the bar across the front of your shoulders with elbows pointing forward. Keep your whole foot planted as you bend your hips and knees, then stand up with control.",
    cue: "Keep your elbows up and your knees tracking in the direction of your toes."
  },
  {
    id: "smith-machine-squat",
    canonicalName: "Smith Machine Squat",
    aliases: ["Smith Squat", "Smith Machine Back Squat"],
    equipment: "Smith machine",
    movementPattern: "Guided back squat",
    targetMuscles: "Quads and glutes",
    images: poster("smith-machine-squat"),
    instructions: "Set the safeties and rest the bar across your upper back. Plant your feet so you can squat comfortably along the rails. Bend your hips and knees, stand back up, then secure the bar when your set ends.",
    cue: "Keep your heels down and your knees aligned with your toes."
  },
  {
    id: "barbell-bent-over-row",
    canonicalName: "Barbell Bent-Over Row",
    aliases: ["Barbell Bent Over Row", "Bent-Over Barbell Row", "Bent Over Barbell Row", "Overhand Barbell Row", "Barbell Bent Over Row - Overhand"],
    equipment: "Barbell and plates",
    movementPattern: "Bent-over horizontal pull",
    targetMuscles: "Lats, upper back and biceps",
    images: poster("barbell-bent-over-row-overhand"),
    instructions: "Grip the bar overhand, soften your knees and hinge at your hips. Row the bar toward your lower ribs, then lower it until your arms are long.",
    cue: "Keep your torso steady as your elbows move back."
  },
  {
    id: "barbell-overhead-press",
    canonicalName: "Standing Barbell Overhead Press",
    aliases: ["Barbell Overhead Press", "Standing Barbell Shoulder Press", "Standing Barbell Strict Press"],
    equipment: "Barbell and rack",
    movementPattern: "Standing vertical press",
    targetMuscles: "Shoulders and triceps",
    images: poster("barbell-overhead-press"),
    instructions: "Start with the bar at the front of your shoulders and brace your trunk. Move your head just enough to let the bar pass, press it overhead, then lower it back to your shoulders.",
    cue: "Keep your legs still and your ribs over your hips."
  },
  {
    id: "parallel-bar-dips",
    canonicalName: "Parallel-Bar Dip",
    aliases: ["Parallel Bar Dip", "Parallel-Bar Dips", "Parallel Bar Dips"],
    equipment: "Fixed parallel dip bars",
    movementPattern: "Bodyweight vertical push",
    targetMuscles: "Triceps, chest and front shoulders",
    images: poster("parallel-bar-dips"),
    instructions: "Support yourself on the handles with arms long. Bend your elbows to lower only as far as your shoulders comfortably allow, then press back up.",
    cue: "Keep your shoulders steady and avoid swinging your legs."
  },
  {
    id: "machine-hip-adduction",
    canonicalName: "Hip Adduction Machine",
    aliases: ["Machine Hip Adduction", "Seated Hip Adduction Machine", "Hip Adductor Machine"],
    equipment: "Seated hip adduction machine",
    movementPattern: "Seated hip adduction",
    targetMuscles: "Inner thighs",
    images: poster("machine-hip-adduction"),
    instructions: "Sit against the back pad with the thigh pads on the inside of your legs. Set a comfortable starting width, bring your thighs together, then let the pads open slowly.",
    cue: "Keep your hips and back against the seat throughout the rep."
  },
  {
    id: "cable-single-arm-lateral-raise",
    canonicalName: "Single-Arm Cable Lateral Raise",
    aliases: ["Single Arm Cable Lateral Raise", "Cable Single-Arm Lateral Raise", "Cable Single Arm Lateral Raise", "Cable Low Single Arm Lateral Raise"],
    equipment: "Low cable pulley and single handle",
    movementPattern: "Single-arm shoulder abduction",
    targetMuscles: "Side shoulders",
    images: poster("cable-low-single-arm-lateral-raise"),
    instructions: "Stand sideways to a low pulley and hold the handle with your outside hand. With a soft elbow, raise your arm out to about shoulder height, then lower it slowly. Switch sides.",
    cue: "Keep your torso still and your shoulder away from your ear."
  },
  {
    id: "ez-bar-preacher-curl",
    canonicalName: "EZ-Bar Preacher Curl",
    aliases: ["EZ Bar Preacher Curl", "EZ-Bar Preacher Curls", "EZ Bar Preacher Curls"],
    equipment: "Preacher curl bench and EZ bar",
    movementPattern: "Supported elbow flexion",
    targetMuscles: "Biceps and brachialis",
    images: poster("ez-bar-preacher-curl"),
    instructions: "Adjust the bench so your upper arms rest on the pad. Curl the EZ bar up from a comfortable stretch, then lower it slowly with your upper arms staying on the pad.",
    cue: "Keep your wrists in line with your forearms."
  },
  {
    id: "cable-rope-overhead-triceps-extension",
    canonicalName: "Cable Rope Overhead Triceps Extension",
    aliases: ["Cable Rope Overhead Tricep Extension", "Overhead Cable Rope Triceps Extension", "Overhead Rope Triceps Extension", "Overhead Rope Tricep Extension"],
    equipment: "Cable pulley and rope attachment",
    movementPattern: "Overhead cable elbow extension",
    targetMuscles: "Triceps",
    images: poster("cable-rope-overhead-tricep-extension"),
    instructions: "Face away from the pulley and hold the rope behind your head with your upper arms raised. Straighten your elbows, then bend them slowly to return the rope behind your head.",
    cue: "Keep your upper arms steady and avoid arching your lower back."
  },
  {
    id: "kneeling-cable-crunch",
    canonicalName: "Kneeling Cable Crunch",
    aliases: ["Kneeling Cable Crunches", "Kneeling Rope Cable Crunch"],
    equipment: "High cable pulley and rope attachment",
    movementPattern: "Resisted trunk flexion",
    targetMuscles: "Abdominals",
    images: poster("kneeling-cable-crunch"),
    instructions: "Kneel facing the pulley with the rope ends by your head. Curl your ribs toward your pelvis, then return slowly to the starting position.",
    cue: "Keep your hips steady and let your abs move your torso."
  },
  {
    id: "trap-bar-deadlift",
    canonicalName: "Trap-Bar Deadlift",
    aliases: ["Trap Bar Deadlift", "Trap-Bar Deadlifts", "Trap Bar Deadlifts", "Hex Bar Deadlift", "Hex-Bar Deadlift"],
    equipment: "Trap bar and plates",
    movementPattern: "Deadlift from the floor",
    targetMuscles: "Quads, glutes, hamstrings and upper back",
    images: poster("trap-bar-deadlift"),
    instructions: "Stand centered inside the bar. Bend your knees and hips, grip both handles and brace your trunk. Push through your feet to stand tall, then lower the bar to the floor with control.",
    cue: "Keep both sides of the bar level as you lift and lower."
  },
  {
    id: "dumbbell-chest-fly",
    canonicalName: "Dumbbell Chest Fly",
    aliases: ["Flat Dumbbell Chest Fly", "Flat Dumbbell Fly", "Dumbbell Chest Flyes", "Dumbbell Chest Flies"],
    equipment: "Two light dumbbells and a flat bench",
    movementPattern: "Flat-bench chest fly",
    targetMuscles: "Chest",
    images: poster("dumbbell-chest-fly"),
    instructions: "Lie on a flat bench with your feet planted and the dumbbells above your chest, palms facing each other. With soft elbows, open your arms until you feel a comfortable chest stretch, then bring the weights back together along the same arc.",
    cue: "Keep a small, steady bend in your elbows throughout the rep."
  },
  {
    id: "chest-supported-t-bar-row",
    canonicalName: "Chest-Supported T-Bar Row",
    aliases: ["Chest Supported T-Bar Row", "Chest Supported T Bar Row", "Chest-Supported T Bar Row"],
    equipment: "Chest-supported T-bar row station",
    movementPattern: "Chest-supported horizontal pull",
    targetMuscles: "Lats, upper back, rear shoulders and biceps",
    images: poster("chest-supported-t-bar-row"),
    instructions: "Set up with your chest against the pad and your feet braced. Take an overhand grip and pull the handles toward your lower ribs, then return slowly until your arms are long.",
    cue: "Keep your chest on the pad and your neck in line with your spine."
  },
  {
    id: "reverse-crunch",
    canonicalName: "Reverse Crunch",
    aliases: ["Reverse Crunches", "Floor Reverse Crunch", "Lying Reverse Crunch"],
    equipment: "Bodyweight and a floor mat",
    movementPattern: "Supine abdominal curl",
    targetMuscles: "Abdominals",
    images: poster("reverse-crunch"),
    instructions: "Lie on your back with arms by your sides and knees bent over your hips. Curl your pelvis toward your ribs so your tailbone lifts slightly, then lower your hips back to the mat.",
    cue: "Keep your head relaxed and move your pelvis without swinging your legs."
  },
  {
    id: "barbell-sumo-deadlift",
    canonicalName: "Barbell Sumo Deadlift",
    aliases: ["Sumo Deadlift", "Sumo Barbell Deadlift", "Barbell Sumo Deadlifts"],
    equipment: "Barbell and plates",
    movementPattern: "Wide-stance deadlift from the floor",
    targetMuscles: "Glutes, inner thighs, quads and hamstrings",
    images: poster("sumo-deadlift"),
    instructions: "Set your feet wide with toes turned slightly out. Grip the bar inside your knees and brace. Push through the floor to stand with the bar close, then lower it under control.",
    cue: "Keep your knees tracking with your toes and finish standing tall."
  },
  {
    id: "kettlebell-swing",
    canonicalName: "Kettlebell Swing",
    aliases: ["Two-Hand Kettlebell Swing", "Two-Handed Kettlebell Swing", "Kettlebell Swings"],
    equipment: "One kettlebell and clear floor space",
    movementPattern: "Ballistic hip hinge",
    targetMuscles: "Glutes and hamstrings",
    images: poster("kettlebell-swing"),
    instructions: "Hold the kettlebell with both hands and hinge to guide it back between your legs. Drive your hips forward so the bell floats to about chest height, then hinge again as it returns.",
    cue: "Let your hips power the swing and keep your arms relaxed."
  },
  {
    id: "dumbbell-farmer-carry",
    canonicalName: "Dumbbell Farmer's Carry",
    aliases: ["Dumbbell Farmer Carry", "Dumbbell Farmers Carry", "Dumbbell Farmer's Walk"],
    equipment: "Two dumbbells and a clear walking path",
    movementPattern: "Two-sided loaded carry",
    targetMuscles: "Grip, upper back and trunk",
    images: poster("dumbbell-farmer-carry"),
    instructions: "Hold a dumbbell at each side and walk with short, controlled steps. Keep the weights steady, then stop and set them down with control.",
    cue: "Stand tall and keep both shoulders level."
  },
  {
    id: "dumbbell-incline-curl",
    canonicalName: "Incline Dumbbell Curl",
    aliases: ["Dumbbell Incline Curl", "Incline Dumbbell Curls", "Incline Bench Dumbbell Curl"],
    equipment: "Two dumbbells and an incline bench",
    movementPattern: "Incline-bench elbow flexion",
    targetMuscles: "Biceps",
    images: poster("dumbbell-incline-curl"),
    instructions: "Sit back on an incline bench and let the dumbbells hang by your sides. Curl them toward your shoulders with palms turning up, then lower them slowly.",
    cue: "Keep your upper arms still and your back supported."
  },
  {
    id: "ez-bar-skullcrusher",
    canonicalName: "EZ-Bar Skullcrusher",
    aliases: ["EZ Bar Skullcrusher", "EZ-Bar Skullcrushers", "Lying EZ-Bar Triceps Extension", "Lying EZ Bar Triceps Extension"],
    equipment: "EZ bar and flat bench",
    movementPattern: "Lying elbow extension",
    targetMuscles: "Triceps",
    images: poster("ez-bar-skullcrusher"),
    instructions: "Lie on a flat bench with the EZ bar above your shoulders. Hold your upper arms steady as you bend your elbows to lower the bar toward the top of your head. Straighten your arms to return.",
    cue: "Keep your wrists steady and lower the bar slowly."
  },
  {
    id: "hanging-leg-raise",
    canonicalName: "Hanging Straight-Leg Raise",
    aliases: ["Hanging Leg Raise", "Hanging Leg Raises", "Hanging Straight Leg Raise", "Hanging Straight-Leg Raises"],
    equipment: "Fixed pull-up bar",
    movementPattern: "Hanging straight-leg raise",
    targetMuscles: "Abdominals and hip flexors",
    images: poster("hanging-leg-raise"),
    instructions: "Hang from the bar and let your body settle. Raise your legs with your knees nearly straight, then lower them slowly until you are still again.",
    cue: "Lift only as high as you can without swinging."
  },
  {
    id: "high-to-low-cable-chop",
    canonicalName: "High-to-Low Cable Wood Chop",
    aliases: ["Standing High-to-Low Cable Chop", "High to Low Cable Chop", "High-to-Low Cable Woodchopper"],
    equipment: "High cable pulley and single handle",
    movementPattern: "Diagonal trunk rotation",
    targetMuscles: "Obliques and abdominals",
    images: poster("standing-high-to-low-cable-chop"),
    instructions: "Stand sideways to a high pulley and hold the handle with both hands. Turn through your hips and trunk as you bring the handle diagonally down across your body. Return slowly and switch sides.",
    cue: "Let your feet pivot as you turn and keep the pull smooth."
  },
  {
    id: "stair-climber",
    canonicalName: "Stair Climber",
    aliases: ["Stair Climber Machine", "StairMill", "Stair Mill", "Rotating Stair Climber"],
    equipment: "Rotating stair-climber machine",
    movementPattern: "Continuous stepping",
    targetMuscles: "Quads, glutes and calves",
    images: poster("stair-climber"),
    instructions: "Start at a comfortable setting and step steadily onto each tread. Stand tall and use the rails lightly for balance.",
    cue: "Set the pace so you can stay upright and place each foot securely."
  },
  ...ownerExercisePriorityVisuals
] as const satisfies readonly ExerciseVisual[];
