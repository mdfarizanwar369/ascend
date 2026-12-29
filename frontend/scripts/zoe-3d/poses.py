"""Pose registration and simple supports for Ascend's exercise illustrations."""

from body import V, around
from flow import Flow, SIDES
from gear import BAND, BLUE, FRAME, PAD, STEEL, UP, WOOD
from lib import ALL, ALT, HOLD, HIPS, LOOSE, LOWER, REP, ex, mirror


SIDE = (1, .22, .62)
FRONT = (.48, .20, 1)
FEET = dict(fw=.075, fo=7, kn=(.12, .1, 1), **LOOSE)
SLOW = [(0, 0), (.08, 0), (.40, 1), (.65, 1), (.95, 0), (1, 0)]


class AscendFlow(Flow):
    def pose(self, index, hips):
        pose = super().pose(index, hips)
        if self.g.get("wall_palms"):
            for sign, side in SIDES:
                width, height, wall = self.P[index]["h" + side]
                floor_palm = around(side, V(-sign, 0, 0), self.b)(V(0, 0, 1))
                palm_depth = self.b.lay(side, floor_palm, 0, 0)[1]
                # Point the fingers up and turn the surface of the palm toward the wall.
                wall_palm = floor_palm[[0, 2, 1]] * V(1, 1, -1)[:, None]
                grip = V(sign * width * self.S, height * self.S, wall * self.S - palm_depth)
                pose["hands"][side] = (grip, wall_palm, pose["hands"][side][2])
        return pose


def demo(id_, title, muscles, poses, seconds=3.8, timing=REP, base=None, **modes):
    ex(title, muscles, poses, seconds, timing, base, id=f"ascend-v1-{id_}", **modes)
    ALL[-1]["set"] = "ascend"


def two_sides(id_, title, muscles, center, side, base=None, seconds=7.2, **modes):
    demo(id_, title, muscles, [center, side, mirror(side)], seconds, ALT, base, **modes)


def mat(z=-.2, length=1.8):
    return lambda g: g.box([0, .004, z], [.80, .008, length], BLUE, .003)


def bench(height, z, width=.52, depth=.38, back=False, x=0):
    def draw(g):
        y = height * g.S
        g.slab([x, y, z * g.S], UP, (width, depth, .055), WOOD, .012)
        for side in (-1, 1):
            for end in (-1, 1):
                where = V(x + side * (width / 2 - .045), 0, z * g.S + end * (depth / 2 - .045))
                g.beam(where, where + V(0, y - .035, 0), .038)
            if back:
                g.beam([x + side * (width / 2 - .045), y, z * g.S - depth / 2 + .03],
                       [x + side * (width / 2 - .045), y + .39, z * g.S - depth / 2 + .03], .033)
        if back:
            g.box([x, y + .31, z * g.S - depth / 2 + .03], [width, .15, .035], WOOD)
    return draw


def step(height, z, width=.55, depth=.37):
    return lambda g: g.box([0, height * g.S / 2, z * g.S], [width, height * g.S, depth], WOOD, .012)


def front_wall(distance, height=1.64):
    return lambda g: g.box([0, height / 2, distance * g.S + .025], [1.5, height, .05], 0xD5DDE4, .008)


def side_wall(g):
    g.box([.57 * g.S + .025, .75, -.18], [.05, 1.5, 1.4], 0xD5DDE4, .008)


def support_rail(g):
    x, y = .54 * g.S, 1.02 * g.S
    g.tube([x, y, -.56], [x, y, .55], .022, STEEL)
    for z in (-.50, .50):
        g.beam([x, 0, z], [x, y, z], .045)
        g.box([x, .02, z], [.36, .04, .08], FRAME)


def band_in_hands(g):
    g.rod(lambda i: g.grip("L", i), lambda i: g.grip("R", i), .010, BAND)


def band_under_feet(g, sides="LR", anchor=None):
    for side in sides:
        foot = anchor or side
        direction = -1 if side == "L" else 1
        g.wrap(g.underfoot(foot), lambda i, s=side: g.grip(s, i), V(direction, 0, .15), .023)
        g.handle(side)


def low_bar(g):
    height, z = 1.02 * g.S, .39 * g.S
    g.tube([-.63, height, z], [.63, height, z], .021, STEEL)
    for x in (-.61, .61):
        g.beam([x, 0, z], [x, height + .04, z], .054)
        g.box([x, .026, z], [.10, .05, .48], FRAME)
