import type { ExerciseVisual } from "./exerciseVisuals";

export const ownerExercisePriorityVisuals = [
  {
    id: "belt-squat",
    canonicalName: "Belt Squat",
    aliases: [],
    equipment: "Belt squat station and belt",
    movementPattern: "Knee-dominant squat",
    targetMuscles: "Quads and glutes",
    instructions: "Fasten the belt around your hips and step into position. Hold the rails lightly, sit between your feet, then stand tall.",
    cue: "Keep even pressure through both feet."
  },
  {
    id: "pendulum-squat-v-squat",
    canonicalName: "Pendulum Squat",
    aliases: [],
    equipment: "Pendulum squat machine",
    movementPattern: "Knee-dominant squat",
    targetMuscles: "Quads and glutes",
    instructions: "Set the machine stops and stand against the pads. Bend your knees and hips together, then push through your feet to stand.",
    cue: "Keep your back supported and use a depth you control."
  },
  {
    id: "machine-45-degree-single-leg-press",
    canonicalName: "45-Degree Single-Leg Press",
    aliases: ["Machine 45 Degree Single Leg Press"],
    equipment: "45-degree leg press with safeties",
    movementPattern: "Single-leg strength",
    targetMuscles: "Quads and glutes",
    instructions: "Start light with one foot centered slightly to its side of the platform. Lower the sled while keeping your hips square, then press it away and switch sides.",
    cue: "Keep your pelvis against the pad."
  },
  {
    id: "dumbbell-step-up-low",
    canonicalName: "Low Dumbbell Step-Up",
    aliases: ["Dumbbell Step-Up (Low)"],
    equipment: "Two dumbbells and a stable low step",
    movementPattern: "Single-leg strength",
    targetMuscles: "Quads and glutes",
    instructions: "Hold the dumbbells at your sides and place one whole foot on the step. Stand up through that foot, then lower slowly and switch sides.",
    cue: "Let the foot on the step do the work."
  },
  {
    id: "dumbbell-walking-lunges",
    canonicalName: "Dumbbell Walking Lunge",
    aliases: ["Dumbbell Walking Lunges"],
    equipment: "Two dumbbells and a clear walking lane",
    movementPattern: "Single-leg strength",
    targetMuscles: "Quads and glutes",
    instructions: "Hold the dumbbells at your sides. Step forward and lower both knees under control, then drive up and step through with the other leg.",
    cue: "Use a stride you can land and leave quietly."
  },
  {
    id: "dumbbell-lateral-lunge",
    canonicalName: "Dumbbell Lateral Lunge",
    aliases: [],
    equipment: "One dumbbell and clear floor space",
    movementPattern: "Single-leg strength",
    targetMuscles: "Glutes, quads and inner thighs",
    instructions: "Hold a dumbbell at your chest and take one step to the side. Sit into the stepping hip and push through that foot to return, then switch sides.",
    cue: "Keep the stepping foot flat and the knee in line with it."
  },
  {
    id: "bodyweight-alternating-lateral-lunge",
    canonicalName: "Alternating Bodyweight Lateral Lunge",
    aliases: ["Bodyweight Alternating Lateral Lunge"],
    equipment: "Clear floor space",
    movementPattern: "Single-leg strength",
    targetMuscles: "Glutes, quads and inner thighs",
    instructions: "Step to one side and sit back into that hip as the other leg stays long. Push back to center and repeat on the other side.",
    cue: "Start with a short step and a shallow bend."
  },
  {
    id: "single-leg-step-down",
    canonicalName: "Single-Leg Step-Down",
    aliases: [],
    equipment: "Stable low step",
    movementPattern: "Single-leg strength",
    targetMuscles: "Quads and glutes",
    instructions: "Stand on a low step with one foot near the edge. Bend the standing knee to tap your other heel on the floor, then stand and switch sides.",
    cue: "Keep the standing knee tracking over your foot."
  },
  {
    id: "machine-45-degree-back-extension",
    canonicalName: "45-Degree Back Extension",
    aliases: ["Machine 45 Degree Back Extension"],
    equipment: "45-degree back extension bench",
    movementPattern: "Hip hinge",
    targetMuscles: "Glutes, hamstrings and lower back",
    instructions: "Set the pad below your hip crease. Fold at the hips with a long spine, then lift until your torso lines up with your legs.",
    cue: "Stop when your body forms a straight line."
  },
  {
    id: "single-leg-dumbbell-romanian-deadlift",
    canonicalName: "Single-Leg Dumbbell Romanian Deadlift",
    aliases: [],
    equipment: "Two dumbbells",
    movementPattern: "Hip hinge",
    targetMuscles: "Hamstrings and glutes",
    instructions: "Hold the dumbbells in front of your thighs. Soften one knee and hinge from that hip as your other leg reaches behind you. Return to standing and switch legs.",
    cue: "Keep your hips square and shorten the hinge if balance shifts."
  },
  {
    id: "nordic-hamstring-curl",
    canonicalName: "Nordic Hamstring Curl",
    aliases: [],
    equipment: "Secure Nordic curl anchor and knee pad",
    movementPattern: "Accessory strength",
    targetMuscles: "Hamstrings",
    instructions: "Kneel with your ankles secured and a clear space in front. Lower forward from your knees and use your hands to catch and assist the return.",
    cue: "Control a short lowering range before going deeper."
  },
  {
    id: "towel-slide-leg-curl",
    canonicalName: "Towel Slide Leg Curl",
    aliases: [],
    equipment: "Two towels or sliders on a smooth floor",
    movementPattern: "Accessory strength",
    targetMuscles: "Hamstrings and glutes",
    instructions: "Lie on your back with your heels on towels and lift your hips slightly. Slide your heels away and pull them back toward you.",
    cue: "Use a short slide and steady hips."
  },
  {
    id: "stability-ball-leg-curl",
    canonicalName: "Stability Ball Leg Curl",
    aliases: [],
    equipment: "Stability ball and clear floor space",
    movementPattern: "Accessory strength",
    targetMuscles: "Hamstrings and glutes",
    instructions: "Lie on your back with your heels on the ball. Lift your hips and pull the ball toward you, then roll it back out smoothly.",
    cue: "Keep the ball centered as you move."
  },
  {
    id: "cable-kickback",
    canonicalName: "Cable Glute Kickback",
    aliases: ["Cable Kickback"],
    equipment: "Low cable pulley and ankle cuff",
    movementPattern: "Accessory strength",
    targetMuscles: "Glutes and hamstrings",
    instructions: "Attach the cuff and hold the cable frame for balance. Move the cuffed leg back from your hip, then return slowly and switch sides.",
    cue: "Keep your hips square and your torso steady."
  },
  {
    id: "banded-clamshell",
    canonicalName: "Banded Clamshell",
    aliases: [],
    equipment: "Mini loop band and mat",
    movementPattern: "Accessory strength",
    targetMuscles: "Side glutes",
    instructions: "Lie on your side with bent knees and the loop above them. Keep your feet together and open the top knee, then lower and switch sides.",
    cue: "Stack your hips and keep the movement small."
  },
  {
    id: "fire-hydrants",
    canonicalName: "Fire Hydrant",
    aliases: ["Fire Hydrants"],
    equipment: "Mat or comfortable floor",
    movementPattern: "Accessory strength",
    targetMuscles: "Side glutes",
    instructions: "Start on hands and knees. Lift one bent knee to the side, pause briefly, then lower it and switch sides.",
    cue: "Keep your hips facing the floor."
  },
  {
    id: "single-leg-standing-calf-raise",
    canonicalName: "Single-Leg Standing Calf Raise",
    aliases: [],
    equipment: "Stable upright support",
    movementPattern: "Accessory strength",
    targetMuscles: "Calves",
    instructions: "Hold a stable support lightly and stand on one leg. Rise onto the ball of your foot, lower slowly and switch sides.",
    cue: "Keep pressure across the ball of the foot."
  },
  {
    id: "tibialis-raise",
    canonicalName: "Tibialis Raise",
    aliases: [],
    equipment: "Clear wall and level floor",
    movementPattern: "Accessory strength",
    targetMuscles: "Front of lower leg",
    instructions: "Lean your back against a wall with feet slightly forward. Keep your heels down as you lift your toes, then lower slowly.",
    cue: "Keep your heels planted throughout."
  },
  {
    id: "calf-press",
    canonicalName: "45-Degree Leg Press Calf Press",
    aliases: ["Calf Press"],
    equipment: "45-degree leg press suited to calf work",
    movementPattern: "Accessory strength",
    targetMuscles: "Calves",
    instructions: "Use a light load and set the safety stops. Place the balls of your feet securely on the platform and move it through your ankles.",
    cue: "Keep a slight knee bend and avoid losing contact with the platform."
  },
  {
    id: "barbell-incline-bench-press",
    canonicalName: "Barbell Incline Bench Press",
    aliases: [],
    equipment: "Barbell, incline bench and rack with safeties",
    movementPattern: "Upper-body press",
    targetMuscles: "Upper chest, front shoulders and triceps",
    instructions: "Set the bench to a low incline and position the safety arms. Lower the bar toward your upper chest, then press it back up.",
    cue: "Keep your upper back supported and the bar path controlled."
  },
  {
    id: "barbell-close-grip-bench-press",
    canonicalName: "Close-Grip Barbell Bench Press",
    aliases: ["Barbell Close Grip Bench Press"],
    equipment: "Barbell, flat bench and rack with safeties",
    movementPattern: "Upper-body press",
    targetMuscles: "Triceps, chest and front shoulders",
    instructions: "Set the safety arms and lie with your feet planted. Take a grip near shoulder width, lower the bar with your elbows close to your sides, then press.",
    cue: "Keep your wrists stacked over your forearms."
  },
  {
    id: "neutral-grip-dumbbell-bench-press",
    canonicalName: "Neutral-Grip Dumbbell Bench Press",
    aliases: [],
    equipment: "Two dumbbells and a flat bench",
    movementPattern: "Upper-body press",
    targetMuscles: "Chest, triceps and front shoulders",
    instructions: "Lie on a flat bench with your palms facing each other. Lower the dumbbells beside your chest, then press them back over your chest.",
    cue: "Keep your feet planted and your wrists steady."
  },
  {
    id: "smith-machine-bench-press",
    canonicalName: "Smith Machine Bench Press",
    aliases: [],
    equipment: "Smith machine and flat bench",
    movementPattern: "Upper-body press",
    targetMuscles: "Chest, triceps and front shoulders",
    instructions: "Center the bench under the bar and set the safety stops. Lower the bar to a comfortable spot over your chest, then press it up.",
    cue: "Check the bar path with a light load first."
  },
  {
    id: "incline-machine-chest-press",
    canonicalName: "Incline Machine Chest Press",
    aliases: [],
    equipment: "Incline chest press machine",
    movementPattern: "Upper-body press",
    targetMuscles: "Upper chest, front shoulders and triceps",
    instructions: "Adjust the seat so the handles start near the upper chest. Keep your back on the pad and press forward and up, then return slowly.",
    cue: "Keep your shoulders supported as the handles return."
  },
  {
    id: "dumbbell-seated-overhead-press",
    canonicalName: "Seated Dumbbell Overhead Press",
    aliases: ["Dumbbell Seated Overhead Press"],
    equipment: "Two dumbbells and a back-supported bench",
    movementPattern: "Upper-body press",
    targetMuscles: "Shoulders and triceps",
    instructions: "Sit with your back supported and start the dumbbells near shoulder height. Press them overhead, then lower to a comfortable depth.",
    cue: "Keep your ribs over your hips as you press."
  },
  {
    id: "dumbbell-rear-delt-fly",
    canonicalName: "Dumbbell Rear Delt Fly",
    aliases: [],
    equipment: "Two light dumbbells",
    movementPattern: "Accessory strength",
    targetMuscles: "Rear shoulders and upper back",
    instructions: "Hinge forward with your knees soft and the dumbbells beneath you. Sweep your arms to the sides with a small elbow bend, then lower slowly.",
    cue: "Lead with your elbows and keep your torso steady."
  },
  {
    id: "machine-lateral-raise",
    canonicalName: "Machine Lateral Raise",
    aliases: [],
    equipment: "Lateral raise machine",
    movementPattern: "Accessory strength",
    targetMuscles: "Side shoulders",
    instructions: "Set the seat so your shoulders line up with the pivots. Raise the pads to a comfortable height, then lower them under control.",
    cue: "Keep your neck relaxed and move smoothly."
  },
  {
    id: "dumbbell-shrug",
    canonicalName: "Dumbbell Shrug",
    aliases: [],
    equipment: "Two dumbbells",
    movementPattern: "Accessory strength",
    targetMuscles: "Upper traps",
    instructions: "Stand tall with the dumbbells at your sides. Lift your shoulders straight up, pause briefly, then lower them slowly.",
    cue: "Keep your head still and lift straight up."
  },
  {
    id: "chest-supported-dumbbell-row",
    canonicalName: "Chest-Supported Dumbbell Row",
    aliases: [],
    equipment: "Two dumbbells and an incline bench",
    movementPattern: "Upper-body pull",
    targetMuscles: "Upper back, lats and biceps",
    instructions: "Lie chest-down on an incline bench. Let the dumbbells hang, then pull your elbows toward your hips and lower slowly.",
    cue: "Keep your chest in contact with the pad."
  },
  {
    id: "cable-seated-single-arm-row",
    canonicalName: "Seated Single-Arm Cable Row",
    aliases: ["Cable Seated Single Arm Row"],
    equipment: "Seated cable row station and single handle",
    movementPattern: "Upper-body pull",
    targetMuscles: "Upper back, lats and biceps",
    instructions: "Sit with your feet braced. Pull one handle toward your lower ribs, then extend your arm under control and switch sides.",
    cue: "Keep your chest facing the machine."
  },
  {
    id: "neutral-grip-lat-pulldown",
    canonicalName: "Neutral-Grip Lat Pulldown",
    aliases: [],
    equipment: "Lat pulldown station and neutral-grip handle",
    movementPattern: "Upper-body pull",
    targetMuscles: "Lats, upper back and biceps",
    instructions: "Secure your thighs and grip the handle with palms facing each other. Pull toward the top of your chest, then let your arms rise slowly.",
    cue: "Drive your elbows down without rocking back."
  },
  {
    id: "straight-arm-lat-pulldown",
    canonicalName: "Straight-Arm Lat Pulldown",
    aliases: [],
    equipment: "High cable pulley and straight-bar attachment",
    movementPattern: "Accessory strength",
    targetMuscles: "Lats and upper back",
    instructions: "Face the high pulley with a soft elbow bend. Sweep the bar down toward your thighs and return it slowly.",
    cue: "Keep the elbow angle steady as your shoulders move."
  },
  {
    id: "band-assisted-pull-up",
    canonicalName: "Band-Assisted Pull-Up",
    aliases: ["Band Assisted Pull-Up"],
    equipment: "Pull-up bar and secured assistance band",
    movementPattern: "Upper-body pull",
    targetMuscles: "Lats, upper back and biceps",
    instructions: "Secure the band to the bar and use a stable step to get set. Pull your elbows down until your chin approaches the bar, then lower slowly.",
    cue: "Use a band that lets you avoid swinging."
  },
  {
    id: "ez-bar-curl",
    canonicalName: "EZ-Bar Curl",
    aliases: ["EZ Bar Curl"],
    equipment: "EZ bar and plates",
    movementPattern: "Accessory strength",
    targetMuscles: "Biceps and forearms",
    instructions: "Hold the angled grips and stand tall. Curl the bar toward your chest, then lower it slowly and fully.",
    cue: "Keep your elbows close to your sides."
  },
  {
    id: "dumbbell-seated-overhead-tricep-extension",
    canonicalName: "Seated Dumbbell Overhead Triceps Extension",
    aliases: ["Dumbbell Seated Overhead Tricep Extension"],
    equipment: "One dumbbell and a back-supported bench",
    movementPattern: "Accessory strength",
    targetMuscles: "Triceps",
    instructions: "Sit with your back supported and hold one dumbbell overhead with both hands. Bend your elbows to lower it behind your head, then extend them.",
    cue: "Use a load you can lower smoothly."
  },
  {
    id: "cable-rope-hammer-curl",
    canonicalName: "Cable Rope Hammer Curl",
    aliases: [],
    equipment: "Low cable pulley and rope attachment",
    movementPattern: "Accessory strength",
    targetMuscles: "Biceps and forearms",
    instructions: "Stand facing a low pulley with palms facing each other. Curl the ends of the rope upward, then lower with control.",
    cue: "Keep your upper arms beside your body."
  },
  {
    id: "machine-cable-v-bar-push-downs",
    canonicalName: "Cable V-Bar Triceps Pushdown",
    aliases: ["Machine Cable V Bar Push Downs"],
    equipment: "High cable pulley and V-bar attachment",
    movementPattern: "Accessory strength",
    targetMuscles: "Triceps",
    instructions: "Grip the V-bar with elbows by your sides. Extend your elbows to press it down, then let your forearms rise slowly.",
    cue: "Keep your shoulders still."
  },
  {
    id: "bicycle-crunches",
    canonicalName: "Bicycle Crunch",
    aliases: ["Bicycle Crunches"],
    equipment: "Mat or comfortable floor",
    movementPattern: "Trunk control",
    targetMuscles: "Abdominals and obliques",
    instructions: "Lie on your back with legs raised. Turn one shoulder toward the opposite knee as the other leg reaches away, then switch sides slowly.",
    cue: "Rotate through your ribs and keep your hands light."
  },
  {
    id: "hollow-body-hold",
    canonicalName: "Hollow Body Hold",
    aliases: [],
    equipment: "Mat or comfortable floor",
    movementPattern: "Trunk control",
    targetMuscles: "Abdominals and hip flexors",
    instructions: "Lie on your back and lift your shoulders and legs slightly. Hold while breathing steadily and keeping your lower back in contact with the floor.",
    cue: "Bend your knees if your back starts to lift."
  },
  {
    id: "machine-crunch",
    canonicalName: "Machine Abdominal Crunch",
    aliases: ["Machine Crunch"],
    equipment: "Abdominal crunch machine",
    movementPattern: "Trunk control",
    targetMuscles: "Abdominals",
    instructions: "Adjust the pads, then bring your ribs toward your pelvis against the resistance. Return under control.",
    cue: "Use your trunk to move the pads."
  },
  {
    id: "captains-chair-knee-raise",
    canonicalName: "Captain’s Chair Knee Raise",
    aliases: ["Captain's Chair Knee Raise"],
    equipment: "Captain’s chair with forearm and back pads",
    movementPattern: "Trunk control",
    targetMuscles: "Abdominals and hip flexors",
    instructions: "Support yourself on the forearm pads and settle against the back pad. Lift your bent knees without swinging and lower them slowly.",
    cue: "Pause with your legs still between reps."
  },
  {
    id: "incline-treadmill-walk",
    canonicalName: "Incline Treadmill Walk",
    aliases: [],
    equipment: "Treadmill with adjustable incline",
    movementPattern: "Cardio and conditioning",
    targetMuscles: "Glutes, quads and calves",
    instructions: "Start at an easy walking pace. Add a small amount of incline once you are steady and keep walking comfortably.",
    cue: "Choose a grade that lets you walk upright."
  },
  {
    id: "treadmill-run",
    canonicalName: "Treadmill Run",
    aliases: [],
    equipment: "Treadmill with safety clip",
    movementPattern: "Cardio and conditioning",
    targetMuscles: "Quads, hamstrings, glutes and calves",
    instructions: "Attach the safety clip and begin by walking. Move to an easy running pace you already use comfortably, then slow to a walk before stopping.",
    cue: "Use a familiar pace and stay centered on the belt."
  },
  {
    id: "jump-rope",
    canonicalName: "Jump Rope",
    aliases: [],
    equipment: "Jump rope and clear overhead and floor space",
    movementPattern: "Cardio and conditioning",
    targetMuscles: "Calves, quads and forearms",
    instructions: "Use short, easy bouts and pause whenever your rhythm fades. Turn the rope with your wrists and make small jumps with soft landings.",
    cue: "Keep the jumps low and take walking breaks as needed."
  },
  {
    id: "assault-bike",
    canonicalName: "Assault Bike",
    aliases: [],
    equipment: "Air bike with moving handles",
    movementPattern: "Cardio and conditioning",
    targetMuscles: "Quads, glutes and upper back",
    instructions: "Set the saddle so your knee stays slightly bent at the bottom of the pedal stroke. Pedal steadily and guide the handles smoothly.",
    cue: "Keep the effort steady and let your arms support the rhythm."
  },
  {
    id: "indoor-cycling-spin-bike",
    canonicalName: "Indoor Cycling (Spin Bike)",
    aliases: [],
    equipment: "Indoor spin bike",
    movementPattern: "Cardio and conditioning",
    targetMuscles: "Quads, glutes and calves",
    instructions: "Adjust the saddle and handlebars before you start. Ride seated with light resistance and increase it gradually while keeping a smooth cadence.",
    cue: "Use enough resistance to keep the pedals controlled."
  },
  {
    id: "open-book-rotation",
    canonicalName: "Open-Book Rotation",
    aliases: ["Open Book Rotation"],
    equipment: "Mat or comfortable floor",
    movementPattern: "Mobility",
    targetMuscles: "Upper back and chest",
    instructions: "Lie on your side with knees together and arms reaching forward. Sweep your upper arm open as your chest rotates, then return and switch sides.",
    cue: "Keep your knees stacked and rotate within a comfortable range."
  },
  {
    id: "90-90-hip-switches",
    canonicalName: "90/90 Hip Switch",
    aliases: ["90/90 Hip Switches"],
    equipment: "Mat or comfortable floor",
    movementPattern: "Mobility",
    targetMuscles: "Hips and glutes",
    instructions: "Sit with both knees bent and feet slightly wider than your hips. Rotate your legs from side to side, using your hands for support if helpful.",
    cue: "Keep the movement slow and within a comfortable range."
  },
  {
    id: "leg-swings-front-to-back",
    canonicalName: "Front-to-Back Leg Swing",
    aliases: ["Leg Swings (Front to Back)"],
    equipment: "Stable rail or upright support and clear space",
    movementPattern: "Mobility",
    targetMuscles: "Hip flexors, hamstrings and glutes",
    instructions: "Hold a stable support and keep a soft standing knee. Swing the other leg gently forward and back, then switch sides.",
    cue: "Start small and keep your torso steady."
  }
] as const satisfies readonly Omit<ExerciseVisual, "images">[];
