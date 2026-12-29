"""Ascend floor and standing mobility sequences."""

from math import cos, pi, sin

from poses import FEET, FRONT, HIPS, SIDE, SLOW, bench, demo, front_wall, mat, two_sides


def register():
    quadruped = dict(hf=0, ha=4, kb=91, ap=59, h=(.18, .006, .48), pin=(0, .055, 0),
                     el=(.50, 0, -1), nod=-9)
    floor_hands = dict(root="pin", at="knees", axes=(0, 1, 1), leg="fk", lf="w",
                       arm="flat", rig="palm-flat", gear=mat(-.06, 1.65), camera=SIDE)
    demo("childs-pose", "Child's Pose", "lb la.7 g.5", [
        dict(lean=89, hf=0, kb=92),
        dict(lean=84, hf=65, kb=154, ap=80, bend=8, nod=7, h=(.20, .006, .54)),
    ], 6.2, SLOW, quadruped, **floor_hands)

    demo("kneeling-hip-flexor-stretch", "Kneeling Hip Flexor Stretch", "hf q.6", [
        dict(hip=(0, .515, -.02), lean=0),
        dict(hip=(0, .485, .08), lean=-3, bend=1),
    ], 6.0, SLOW, dict(**HIPS, fzR=.43, fzL=-.49, fpL=72, fwL=.058, fwR=.075,
                      foL=0, foR=4, knL=(.05, -.6, 1), knR=(.10, .3, 1)),
         root="fix", gear=mat(-.21, 1.1), camera=SIDE)

    demo("standing-quad-stretch", "Standing Quad Stretch", "q hf.55", [
        dict(hfR=-5, kbR=143, hR=(.074, .915, -.335)),
        dict(hfR=-7, kbR=149, hR=(.067, .950, -.293), lean=1),
    ], 6.1, SLOW, {**FEET, "fwL": .04, "hip": (-.075, 0, 0), "apR": 22,
                  "thR": (-1, .25, .07), "elR": (.6, .2, -.75), "uL": (.36, -1, .05)},
         root="high", legR="fk", lf="w", armR="ik", hand="w", touch=True, rig="grip", camera=(1, .20, .44))

    demo("bench-hamstring-stretch", "Bench Hamstring Stretch", "h ca.45", [
        dict(lean=5, hip=(0, 0, -.105), drop=.055),
        dict(lean=28, hip=(0, 0, -.12), drop=.055, bend=0),
    ], 6.4, SLOW, {**FEET, "fzR": .64, "fyR": .429, "fpR": -14, "fwR": .07,
                  "fzL": -.10, "u": (.22, -1, .24), "eb": 24},
         root="high", gear=bench(.43, .635, width=.72), camera=SIDE)

    reaching_under = dict(lean=96, pside=-3, side=-12, twist=-25, nod=5, look=-13,
                          flR=0, hR=(-.47, -.22, .18), thR=(.15, .58, .80), elR=(.45, .15, -.80))
    two_sides("thread-the-needle", "Thread the Needle", "ub rd.75 ob.62", dict(lean=89), reaching_under,
              {**quadruped, "hw": (.18, .005, .46), "fl": 1},
              root="pin", at="knees", axes=(0, 1, 1), leg="fk", lf="w", arm="mix", palm=True,
              rig="palm-flat", gear=mat(-.10, 1.72), camera=(.93, .30, .65))

    demo("cat-cow", "Cat-Cow Stretch", "lb ub.8 co.6", [
        dict(lean=90, bend=0, nod=-3),
        dict(lean=101, bend=-15, nod=-25),
        dict(lean=83, bend=25, nod=24),
    ], 6.0, [(0, 0), (.10, 0), (.32, 1), (.46, 1), (.65, 2), (.78, 2), (1, 0)],
         quadruped, **floor_hands)

    demo("standing-calf-stretch", "Standing Calf Stretch", "ca.9 h.4", [
        dict(hip=(0, .85, .058), lean=10),
        dict(hip=(0, .825, .133), lean=15),
    ], 6.2, SLOW, dict(fw=.066, fzR=.28, fzL=-.37, fpL=0, fo=3, kn=(.08, .15, 1),
                      h=(.19, 1.43, .66), el=(.72, -.7, -.4)),
         root="fix", arm="ik", hand="w", wall_palms=True, touch=True,
         rig="palm-flat", gear=front_wall(.66), camera=(-1, .24, -.26))

    folded = dict(h=(.045, -.15, .192), th=(.10, 1, .12), el=(.82, -.28, -.35))
    two_sides("standing-torso-rotation", "Standing Torso Rotation", "ob co.8 ub.5", {},
              dict(twist=29, look=17, pturn=4), {**FEET, **folded, "drop": .022},
              root="high", arm="ik", af="c", rig="palm", camera=FRONT)

    two_sides("standing-side-bend", "Standing Side Bend", "ob la.74 sd.45", {},
              dict(side=17, pside=2, uL=(.12, 1, .08), ebL=12, elL=(.87, .14, -.18), twL=95),
              FEET, root="high", af="c", camera=FRONT)

    demo("standing-chest-opener", "Standing Chest Opener", "ch fd.7 ub.45", [
        dict(h=(.024, .87, -.21), bend=-1),
        dict(h=(.025, .94, -.30), bend=-5, sh=(0, -.006, -.022)),
    ], 6.3, SLOW, {**FEET, "th": (.56, .48, -.18), "el": (.85, -.48, -.1)},
         root="high", arm="ik", hand="w", rig="palm", camera=(.91, .18, -.66))

    two_sides("standing-hamstring-hinge", "Standing Hamstring Hinge", "h ca.5", {},
              dict(lean=34, drop=.085, hip=(-.057, 0, -.13), fzR=.42, fpR=-21,
                   fzL=-.076, h=(.11, -.47, .15)), {**FEET, "h": (.15, -.48, .08),
                   "th": (.60, .10, .45), "el": (.80, .10, -.35)},
              root="high", arm="ik", rig="palm", camera=SIDE)

    two_sides("standing-cross-body-shoulder-stretch", "Standing Cross-Body Shoulder Stretch", "rd ub.76", {},
              dict(hR=(-.405, -.018, .30), hL=(-.09, -.12, .245), thR=(.18, 1, .03),
                   thL=(0, 1, .05), elR=(.15, -.90, -.37), elL=(.83, -.26, -.28)),
              {**FEET, "h": (.09, -.52, .06), "th": (-.6, .18, .3), "el": (.85, -.32, -.35)},
              root="high", arm="ik", rig="palm", camera=(.45, .18, 1))

    two_sides("standing-hip-flexor-stretch", "Standing Hip Flexor Stretch", "hf q.56", {},
              dict(fzR=.25, fzL=-.33, fpL=38, drop=.086, lean=-3, bend=2, hip=(0, 0, .034)),
              {**FEET, **HIPS}, root="high", camera=SIDE)

    two_sides("standing-lateral-hip-shift", "Standing Lateral Hip Shift", "ad g.72", dict(drop=.06),
              dict(hip=(.22, 0, -.07), drop=.125, lean=17, pside=-3),
              {**FEET, **HIPS, "fw": .245, "fo": 16, "kn": (.50, .05, 1)},
              root="high", camera=FRONT)

    # Two small circles in opposite directions, with both feet grounded.
    circle = [dict(hip=(.044 * cos(i * pi / 4), 0, .044 * sin(i * pi / 4)),
                   lean=4 * sin(i * pi / 4), pside=3 * cos(i * pi / 4)) for i in range(8)]
    demo("standing-hip-circles", "Standing Hip Circles", "g hf.65 lb.5", circle + [circle[0]] + circle[:0:-1],
         8.0, None, {**FEET, **HIPS, "drop": .037}, root="high", flow=True, camera=FRONT)
