"""Ascend walking, marching, balance and lateral stepping previews."""

from gear import BAND
from gym import Piece
from lib import mirror
from sets.r_cardio import gait

from poses import FEET, FRONT, SIDE, demo, side_wall, support_rail, two_sides


WALK = dict(L=.29, B=.28, duty=.64, lift=.081, kick=.019, heel=39, toe=-13, lean=3,
            bounce=.007, low=.019, arms=17, eb=22, twist=4, amid=1)
WALK_BASE = {**FEET, "fw": .046, "fo": 4, "kn": (.11, .16, 1), "el": (.32, .03, -.9), "tw": 80}
WALK_MUSCLES = "q.85 g.72 h.66 ca.86 hf.47"
BRISK = {**WALK, "L": .36, "B": .34, "duty": .61, "lift": .100, "arms": 24, "twist": 5, "lean": 5}
JOG = {**WALK, "L": .28, "B": .34, "duty": .44, "lift": .206, "arms": 30, "eb": 76, "twist": 6,
       "kick": .07, "heel": 44, "lean": 7, "low": .025, "bounce": .014}


def walk_cycle(id_, title, seconds, config, **modes):
    pose = gait(**config)
    demo(id_, title, WALK_MUSCLES, [pose(i / 16) for i in range(16)], seconds, None, WALK_BASE,
         root="high", flow=True, camera=SIDE, **modes)


def intervals(id_, title, second, fast_cycle):
    median_cycle = (1.24 + fast_cycle) / 2
    durations = [1.24, 1.24, median_cycle, fast_cycle, fast_cycle, median_cycle]
    transitions = [(WALK, WALK), (WALK, WALK), (WALK, second),
                   (second, second), (second, second), (second, WALK)]
    poses, timing, elapsed = [], [], 0.
    for seconds, (start, end) in zip(durations, transitions):
        for phase in range(16):
            fraction = phase / 16
            blend = fraction * fraction * (3 - 2 * fraction)
            config = {key: value + (end[key] - value) * blend for key, value in start.items()}
            poses.append(gait(**config)(fraction))
            timing.append((elapsed + fraction * seconds) / sum(durations))
        elapsed += seconds
    demo(id_, title, WALK_MUSCLES, poses, sum(durations), timing, WALK_BASE,
         root="high", flow=True, camera=SIDE, fast=100)


def sideways(id_, title, band=False):
    stance = .085 if band else .046
    ground = dict(fwL=stance, fwR=stance, hip=(0, 0, 0))
    lift = dict(fwL=stance, fwR=.137, fyR=.070, hip=(.039, 0, -.018))
    open_ = dict(fwL=stance, fwR=.225, hip=(.172, 0, -.018))
    heel = dict(fwL=-.066 if band else -.117, fwR=.225, fyL=.053, hip=(.251, 0, -.015))
    together = dict(fwL=-.080 if band else -.164, fwR=.225, hip=(.274, 0, -.015))
    motions = [ground, lift, open_, heel, together, heel, open_, lift,
               ground, mirror(lift), mirror(open_), mirror(heel), mirror(together),
               mirror(heel), mirror(open_), mirror(lift)]
    base = {**FEET, "drop": .107 if band else .047, "fo": 8, "lean": 17 if band else 6,
            "u": (.20, -.89, .28), "eb": 52 if band else 24, "kn": (.25, .12, 1)}
    gear = (lambda g: g.loop("thigh", .74, w=.046, color=BAND)) if band else None
    demo(id_, title, "ab g.86 q.73 co.4", motions, 8.0, None, base,
         root="high", flow=True, camera=FRONT, gear=gear)


def march(id_, title, height, seconds, arm):
    high = dict(fyR=height, fzR=.11 + .36 * height, hip=(-.055, 0, .015),
                uL=(.18, -1, arm), uR=(.16, -1, -.22), ebL=40, ebR=15, twist=1.1, fpR=14)
    two_sides(id_, title, "hf q.78 co.55 ca.4", {}, high, {**FEET, "drop": .044, "fw": .058},
              seconds=seconds, root="high", camera=(.72, .20, 1))


def register():
    sideways("band-monster-walk", "Band Monster Walk", band=True)
    sideways("side-step-touch", "Side Step Touch")
    walk_cycle("easy-walk", "Easy Walk", 1.24, WALK)
    walk_cycle("brisk-walk", "Brisk Walk", .97, BRISK)
    treadmill = Piece("treadmill", at=(0, 0, .30))
    walk_cycle("treadmill-walk", "Treadmill Walk", 1.12, {**WALK, "L": .27, "B": .29},
               gear=lambda g: g.place(treadmill, skip=(2,)), raised=lambda _scale: .203)
    intervals("walk-intervals", "Walk Intervals", BRISK, .97)
    intervals("walk-jog-intervals", "Walk-Jog Intervals", JOG, .80)

    march("gentle-knee-march", "Gentle Knee March", .119, 3.9, .27)
    march("march-in-place", "March in Place", .248, 3.4, .51)
    march("standing-knee-raise", "Standing Knee Raise", .427, 6.3, .22)

    together = dict(fw=.073, fz=0)
    step_a = dict(fwL=.015, fwR=.035, fyL=.08, fzL=.105, fzR=-.114)
    tandem = dict(fw=.005, fzL=.119, fzR=-.136, hip=(.014, 0, -.013))
    demo("tandem-stand", "Tandem Stand", "ca ab.62 g.54 co.53",
         [together, step_a, tandem, mirror(step_a), mirror(tandem)], 9.4,
         [(0, 0), (.06, 0), (.14, 1), (.22, 2), (.40, 2), (.49, 0), (.58, 3), (.66, 4), (.87, 4), (1, 0)],
         {**FEET, "drop": .038, "fo": 1, "u": (.43, -1, .09)}, root="high", gear=support_rail, camera=FRONT)

    two_sides("supported-single-leg-stand", "Supported Single-Leg Stand", "g ab.8 ca.66 co.48", {},
              dict(fyL=.12, fpL=9, fzL=.089, hip=(.117, 0, -.014), drop=.049),
              {**FEET, "hR": (.55, 1.095, .055), "thR": (0, .65, .63), "elR": (.65, -.66, -.37),
               "uL": (.26, -1, .10), "drop": .031}, seconds=8.4, root="high", armR="ik", hand="w",
              rig="palm", gear=side_wall, camera=(-.72, .23, .92))

    two_sides("standing-cross-body-knee-drive", "Standing Cross-Body Knee Drive", "co ob.92 hf.81", {},
              dict(fyR=.35, fzR=.25, fpR=12, hip=(-.105, 0, .024), twist=-20, lean=11,
                   uL=(-.41, -.52, .82), ebL=77, elL=(.52, -.73, -.2), uR=(.32, -1, -.19)),
              {**FEET, "u": (.18, -.91, .23), "eb": 57, "drop": .044},
              seconds=6.8, root="high", af="c", camera=(.62, .23, 1))
