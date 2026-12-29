"""Ascend strength movements with their specified equipment and contacts."""

from body import V
from gear import BAND, FRAME
from lib import ALL
from sets.d_hinge import flat_db
from sets.g_push import plank
from sets.s_machines import rows

from poses import (ALT, FEET, FRONT, HOLD, LOWER, REP, SIDE, SLOW, band_in_hands,
                   band_under_feet, bench, demo, front_wall, low_bar, mat, step,
                   support_rail, two_sides)


def anchored_band(g):
    anchor = V(0, 1.28 * g.S, .99 * g.S)
    g.beam([0, 0, anchor[2]], [0, 1.65 * g.S, anchor[2]], .062, color=FRAME)
    g.box([0, .03, anchor[2]], [.62, .06, .31], FRAME)
    for k, side in (("L", -1), ("R", 1)):
        g.wrap(anchor + V(.038 * side, 0, 0), lambda i, k=k: g.grip(k, i), V(side, .1, 0), .023)
        g.handle(k)


def band_around_back(g):
    def behind(i, side):
        return g.at("shoulder" + side, i) + V(0, -.035, -.105)
    g.rod(lambda i: behind(i, "L"), lambda i: behind(i, "R"), .015, BAND)
    for side in "LR":
        g.rod(lambda i, side=side: behind(i, side), lambda i, side=side: g.grip(side, i), .015, BAND)
        g.handle(side)


def register():
    top = dict(lean=0, drop=.012, hip=(0, 0, 0), u=(.08, -1, .21))
    hinge = dict(lean=60, drop=.045, hip=(0, 0, -.17), bend=1, nod=-5, u=(.10, -1, -.36))
    weights = {**FEET, "fw": .075, "el": (.38, 0, -.90), "eb": 5, "tw": 151}
    demo("dumbbell-romanian-deadlift", "Dumbbell Romanian Deadlift", "h g.9 lb.38 fa.35", [top, hinge],
         4.6, LOWER, weights, prop="dumbbell", held="LR", root="high", camera=(1, .22, .62))
    demo("standing-bodyweight-hip-hinge", "Standing Bodyweight Hip Hinge", "h g.9 lb.33", [
        dict(lean=1, drop=.014, hip=(0, 0, 0)), dict(lean=50, drop=.046, hip=(0, 0, -.155), nod=-4),
    ], 4.2, LOWER, {**FEET, "u": (.19, -.65, .40), "eb": 88, "el": (.8, -.2, -.1)},
         root="high", af="c", camera=SIDE)
    demo("kickstand-hip-hinge", "Kickstand Hip Hinge", "h g.9 lb.32", [
        dict(lean=1, drop=.027, hip=(-.036, 0, .03)),
        dict(lean=58, drop=.075, hip=(-.046, 0, -.12), nod=-5),
    ], 4.6, LOWER, {**FEET, "fw": .062, "fzL": .10, "fzR": -.27, "fpR": 43,
                   "u": (.20, -.65, .38), "eb": 95, "el": (.8, -.1, -.24)},
         root="high", af="c", camera=SIDE)

    demo("band-pull-apart", "Band Pull-Apart", "rd ub.85 tp.43", [
        dict(u=(.14, -.035, 1), sh=(0, 0, .025)),
        dict(u=(1, -.032, .19), sh=(0, 0, -.025)),
    ], 4.2, REP, {**FEET, "el": (.22, -.93, -.16), "eb": 8, "tw": 163},
         root="high", rig="grip", gear=band_in_hands, camera=(.65, .21, 1))

    demo("standing-band-chest-press", "Standing Band Chest Press", "ch tr.78 fd.6", [
        dict(h=(.14, -.13, .116), el=(.83, -.35, -.22)),
        dict(h=(.017, -.12, .62), el=(.48, -.55, -.5)),
    ], 4.2, REP, {**FEET, "fzR": .23, "fzL": -.24, "fpL": 32, "drop": .055,
                  "lean": 9, "th": (-.82, .25, .05)}, root="high", arm="ik", rig="grip",
         gear=band_around_back, camera=(.84, .24, .76))

    demo("seated-dumbbell-calf-raise", "Seated Dumbbell Calf Raise", "ca", [
        dict(fp=0, bar=(.62, .145)), dict(fp=27, bar=(.675, .138)),
    ], 3.8, REP, dict(hip=(0, .553, -.22), fw=.086, fz=.27, fo=6, kn=(.11, .36, 1),
                     lean=7, gw=.083, th=(-1, 0, .08), el=(.68, -.4, -.35)),
         root="fix", arm="bar", barf="w", prop="dumbbell", gear=bench(.448, -.22, width=.86), camera=SIDE)

    demo("dumbbell-floor-glute-bridge", "Dumbbell Floor Glute Bridge", "g h.80 co.40", [
        dict(lean=-86, bend=-1, nod=5), dict(lean=-115, bend=5, nod=19),
    ], 4.5, REP, dict(pin=(0, .052, -1.015), fw=.073, fo=7, kn=(.076, 1, 0),
                     h=(.088, .17, -.045), th=(-1, 0, .10), el=(.91, -.2, -.25)),
         root="pin", at="back", axes=(0, 1, 1), arm="ik", hand="hip",
         rig="grip", gear=lambda g: (mat(-.4, 1.65)(g), flat_db(g, -.045)), camera=(1, .26, .45))

    demo("wall-push-up", "Wall Push-Up", "ch tr.75 fd.58 co.4", [
        dict(hip=(0, .927, .051), lean=8),
        dict(hip=(0, .865, .253), lean=22),
    ], 4.1, LOWER, dict(fw=.073, fo=5, kn=(.07, .18, 1), h=(.225, 1.43, .65),
                       el=(.68, -.46, -.53), nod=-8),
         root="fix", arm="ik", hand="w", wall_palms=True, touch=True,
         rig="palm-flat", gear=front_wall(.65), camera=(-1, .25, -.24))

    sit = dict(hip=(0, .525, -.25), lean=26, u=(.18, -.14, 1), eb=15)
    rise = dict(hip=(0, .68, -.17), lean=37, u=(.14, -.18, 1), eb=13)
    stand = dict(hip=(0, .935, -.013), lean=1, u=(.18, -1, .10), eb=12)
    seat_base = dict(fw=.093, fz=.088, fo=11, kn=(.16, .36, 1), el=(.63, -.1, -.76), tw=89)
    demo("chair-squat", "Chair Squat", "q g.90 h.44", [stand, rise, sit], 5.0,
         [(0, 0), (.08, 0), (.32, 1), (.49, 2), (.56, 2), (.73, 1), (.96, 0), (1, 0)], seat_base,
         root="fix", gear=bench(.438, -.32, back=True), camera=(1, .24, .58))
    demo("bench-sit-to-stand", "Bench Sit-to-Stand", "q g.91 co.42", [
        {**sit, "lean": 10, "u": (.18, -.76, .37)}, rise, stand,
    ], 5.4, [(0, 0), (.10, 0), (.32, 1), (.48, 2), (.60, 2), (.74, 1), (.96, 0), (1, 0)],
         seat_base, root="fix", gear=bench(.44, -.34, width=1.15, back=True), camera=(1, .23, .58))

    prone = dict(lean=90, hip=(0, .18, 0), hf=0, kb=7, ha=4, ap=65, nod=-6,
                 el=(.1, -.18, -.98), floor=.014)
    prone_modes = dict(root="rest", on=("pelvis", "chest", "thigh"), leg="fk", rig="palm",
                       gear=mat(.03, 2.08), camera=(.76, .48, .82))
    demo("prone-w-raise", "Prone W Raise", "rd ub.91 tp.6", [
        dict(u=(1, -.017, .20), eb=85, sh=(0, 0, .010)),
        dict(u=(.96, .18, .23), eb=83, sh=(0, .012, -.018)),
    ], 4.2, REP, {**prone, "tw": 143}, **prone_modes)
    demo("reverse-snow-angel", "Reverse Snow Angel", "rd ub.86 sd.54", [
        dict(u=(.26, .11, -.96), el=(.9, -.60, .04)),
        dict(u=(1, .12, .02), el=(.04, -.80, -.60)),
        dict(u=(.22, .13, .97), el=(.75, -.62, -.12)),
    ], 6.2, [(0, 0), (.08, 0), (.27, 1), (.48, 2), (.56, 2), (.77, 1), (.97, 0), (1, 0)],
         {**prone, "eb": 8, "tw": 156}, **prone_modes)

    split = {**FEET, "fzL": .32, "fzR": -.43, "fw": .059, "fpR": 53,
             "hip": (0, 0, -.022), "knL": (.08, .12, 1), "knR": (.05, -.22, 1)}
    dip = [dict(drop=.065, lean=4), dict(drop=.226, lean=12, hip=(-.016, 0, .005))]
    demo("supported-split-squat", "Supported Split Squat", "q g.85 h.46", dip, 4.8, LOWER,
         {**split, "hR": (.50, 1.035, .092), "thR": (0, 0, 1), "elR": (.58, -.55, -.68)},
         root="high", armR="ik", hand="w", rig="grip", gear=support_rail, camera=(1, .19, .6))
    demo("stationary-split-squat", "Stationary Split Squat", "q g.87 h.46", dip, 4.8, LOWER,
         split, root="high", camera=SIDE)

    step_z, step_height = .45, .18
    floor = dict(hip=(0, .91, 0), fzR=0, fyR=0, fzL=0, fyL=0)
    foot_lift = dict(hip=(-.04, .912, .025), fzR=.20, fyR=.251, fzL=0, fyL=0, lean=11)
    foot_on = dict(hip=(.016, .91, .10), fzR=step_z, fyR=step_height, fzL=0, fyL=0, lean=15)
    follow = dict(hip=(.043, 1.01, .36), fzR=step_z, fyR=step_height, fzL=.20, fyL=.257, lean=9)
    atop = dict(hip=(0, 1.09, .47), fzL=step_z, fyL=step_height, fzR=step_z, fyR=step_height, lean=2)
    demo("low-step-up", "Low Step-Up", "q g.85 ca.45", [floor, foot_lift, foot_on, follow, atop], 7.2,
         [(0, 0), (.045, 0), (.14, 1), (.26, 2), (.39, 3), (.49, 4), (.57, 4), (.68, 3), (.80, 2), (.89, 1), (.98, 0), (1, 0)],
         {**FEET, "fw": .069}, root="fix", gear=step(step_height, step_z), camera=SIDE)

    for id_, title, knee, prop in [
        ("standing-calf-raise", "Standing Calf Raise", False, None),
        ("standing-dumbbell-calf-raise", "Standing Dumbbell Calf Raise", False, "dumbbell"),
        ("bent-knee-calf-raise", "Bent-Knee Calf Raise", True, None),
    ]:
        base_drop = .048 if knee else .011
        demo(id_, title, "ca", [dict(fp=0, drop=base_drop), dict(fp=25, drop=base_drop - .035)],
             4.4, REP, {**FEET, "fz": 0, "lean": 9 if knee else 2, "u": (.15, -1, .04),
                        "eb": 10, "tw": 88}, prop=prop, held="LR" if prop else None, root="high", camera=SIDE)

    demo("anchored-standing-band-row", "Anchored Standing Band Row", "la ub.86 bi.57", [
        dict(h=(.045, -.12, .585), el=(.40, -.61, -.66)),
        dict(h=(.033, -.19, .078), el=(.38, -.41, -.87)),
    ], 4.3, REP, {**FEET, "drop": .041, "lean": 6, "th": (-.16, .85, .35), "fzR": .067},
         root="high", arm="ik", rig="grip", gear=anchored_band, camera=SIDE)

    demo("seated-band-row", "Seated Band Row", "la ub.86 bi.58", [
        dict(h=(.025, -.23, .58), el=(.44, -.60, -.50)),
        dict(h=(.04, -.25, .101), el=(.38, -.35, -.92)),
    ], 4.2, REP, dict(hip=(0, .114, -.33), lean=2, fz=.46, fw=.074, fp=-18, fo=3,
                      th=(-.2, .84, .35), kn=(.08, 1, .06)),
         root="fix", arm="ik", rig="grip", gear=band_under_feet, camera=SIDE)

    demo("band-overhead-triceps-extension", "Band Overhead Triceps Extension", "tr fd.42", [
        dict(h=(.08, .235, -.28), el=(.47, -.21, -.78)),
        dict(h=(.018, .59, -.024), el=(.50, -.27, -.68)),
    ], 4.4, REP, {**FEET, "fzR": -.22, "fpR": 14, "fzL": .16, "drop": .044,
                   "th": (-.61, .11, .55), "lean": 4}, root="high", arm="ik", rig="overhead",
         gear=lambda g: band_under_feet(g, anchor="R"), camera=(1, .22, .46))

    demo("dumbbell-suitcase-hold", "Dumbbell Suitcase Hold", "fa ob.84 co.76 tp.49", [
        dict(lean=0, drop=.014), dict(lean=0, drop=.016, bend=-1, sh=(0, .003, 0)),
    ], 5.5, HOLD, {**FEET, "uR": (.145, -1, .045), "uL": (.26, -1, .02), "twR": 89},
         root="high", prop="dumbbell", held="R", camera=FRONT)

    neutral = dict(drop=.012)
    rising = dict(fwR=.186, fyR=.13, hip=(.034, 0, -.045), drop=.032)
    squat = dict(fwR=.295, hip=(.195, 0, -.11), drop=.133, lean=24, u=(.12, -.08, 1), eb=23)
    from lib import mirror
    demo("lateral-squat-step", "Lateral Squat Step", "g q.90 ad.75", [neutral, rising, squat, mirror(rising), mirror(squat)],
         8.0, [(0, 0), (.09, 1), (.23, 2), (.31, 2), (.40, 1), (.49, 0), (.59, 3), (.73, 4), (.81, 4), (.90, 3), (1, 0)],
         FEET, root="high", camera=FRONT)

    demo("standing-upper-back-squeeze", "Standing Upper-Back Squeeze", "ub rd.72 tp.65", [
        dict(sh=(0, 0, .023), u=(.17, -1, .02), bend=1),
        dict(sh=(0, 0, -.026), u=(.22, -1, -.15), bend=-4),
    ], 4.5, REP, {**FEET, "el": (.65, .15, -.77), "eb": 91, "tw": 103}, root="high", camera=(.82, .18, -.70))

    demo("upright-low-bar-row", "Upright Low-Bar Row", "la ub.89 bi.59", [
        dict(hip=(0, .889, .062), lean=-19), dict(hip=(0, .916, .24), lean=-3),
    ], 4.1, REP, dict(fw=.08, fz=.326, fo=6, kn=(.14, .39, 1), h=(.22, 1.02, .39),
                      th=(-1, 0, 0), el=(.55, -.66, -.48)), root="fix", arm="ik", hand="w",
         rig="grip", touch=True, gear=low_bar, camera=(1, .23, .6))

    for id_, title, raised, knees in [
        ("bench-incline-plank-hold", "Bench Incline Plank Hold", .44, False),
        ("kneeling-push-up-hold", "Kneeling Push-Up Hold", 0, True),
    ]:
        angle, back, reach = plank(raised, arm=.550 if knees else .547, knees=knees)
        demo(id_, title, "co ch.66 fd.72 tr.55", [dict(lean=90 - angle), dict(lean=89.4 - angle, bend=1.0)],
             5.4, HOLD, dict(pin=(0, .055 if knees else 0, -back - reach), h=(.222, raised, 0),
                            el=(.63, .06, -.76), hf=0, kb=80 if knees else 6,
                            ap=40 if knees else angle - 24, ha=3, nod=-10),
             root="pin", at="knees" if knees else "tips", leg="fk", arm="flat", rig="palm-flat",
             gear=mat(-.56, 1.46) if knees else bench(raised, 0, width=1.10, depth=.36), camera=(1, .23, .44))

    demo("standing-band-hammer-curl", "Standing Band Hammer Curl", "bi fa.83", [
        dict(eb=11), dict(eb=121),
    ], 4.0, REP, {**FEET, "u": (.15, -.98, .17), "el": (.36, 0, -.98), "tw": 91},
         root="high", rig="grip", gear=band_under_feet, camera=SIDE)

    demo("standing-band-triceps-kickback", "Standing Band Triceps Kickback", "tr rd.35", [
        dict(ebR=94), dict(ebR=10),
    ], 4.1, REP, {**FEET, "fzR": .22, "fzL": -.15, "lean": 37, "drop": .099,
                   "hip": (0, 0, -.113), "uR": (.17, -.05, -.98), "elR": (.14, .97, -.12),
                   "twR": 90, "uL": (.29, -.93, .07)}, root="high", rig="grip",
         gear=lambda g: band_under_feet(g, sides="R", anchor="R"), camera=(1, .25, .51))

    # Fit the original motion to the existing seat, chest pad and moving grips.
    demo("chest-supported-machine-row", "Chest-Supported Machine Row", "ub la.88 bi.61", [{}, {}])
    rows("Chest-Supported Machine Row")
    row = ALL[-1]
    row.update(id="ascend-v1-chest-supported-machine-row", set="ascend", seconds=4.4, camera=(-1, .28, .65))
    row["spec"]["times"] = [(0, 0), (.075, 0), (.40, 1), (.55, 1), (.94, 0), (1, 0)]
    row["spec"]["keys"] = [dict(sw=.46, el=(.77, -.95, -.42)), dict(sw=.93, el=(.5, -.35, -1))]
