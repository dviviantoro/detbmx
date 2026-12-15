"""Simulated-annealing placement of the free parts inside their group zones."""
import math, random

def rot_pt(x, y, deg):
    d = deg % 360
    if d == 0: return x, y
    if d == 90: return y, -x
    if d == 180: return -x, -y
    return -y, x

class PInfo:
    def __init__(self, ref, bbox, pads, zone=None, fixed=None, group=None):
        self.ref, self.bbox, self.pads, self.zone, self.fixed, self.group = ref, bbox, pads, zone, fixed, group
        self.near = []                  # (anchor ref, anchor pin, weight)
        self.flip = False               # bottom side: mirrored in x
        self.both = False               # through-hole part: occupies both sides
        self.halo = 0.0                 # extra free space other parts keep around it during annealing
        self.rots = (0, 90, 180, 270)
        self.x = self.y = 0.0
        self.rot = 0
    def rect(self, x=None, y=None, rot=None, margin=0.0):
        x = self.x if x is None else x; y = self.y if y is None else y; rot = self.rot if rot is None else rot
        x1, y1, x2, y2 = self.bbox
        if self.flip: x1, x2 = -x2, -x1
        pts = [rot_pt(a, b, rot) for a in (x1, x2) for b in (y1, y2)]
        xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
        m = margin + (self.halo if margin > 0 else 0.0)
        return (x + min(xs) - m, y + min(ys) - m, x + max(xs) + m, y + max(ys) + m)
    def pad(self, pin, x=None, y=None, rot=None):
        x = self.x if x is None else x; y = self.y if y is None else y; rot = self.rot if rot is None else rot
        px, py = self.pads[pin]
        if self.flip: px = -px
        rx, ry = rot_pt(px, py, rot)
        return x + rx, y + ry

def overlap(a, b):
    w = min(a[2], b[2]) - max(a[0], b[0]); h = min(a[3], b[3]) - max(a[1], b[1])
    return w * h if (w > 0 and h > 0) else 0.0

def outside(r, z):
    return max(0, z[0] - r[0]) + max(0, r[2] - z[2]) + max(0, z[1] - r[1]) + max(0, r[3] - z[3])

def anneal(infos, nets, board, iters=60000, seed=1, margin=0.4, weights=None, log=print):
    rnd = random.Random(seed)
    by = {i.ref: i for i in infos}
    movable = [i for i in infos if i.fixed is None]
    for i in infos:
        if i.fixed is not None:
            i.x, i.y, i.rot = i.fixed
    # initial spread inside zones
    for i in movable:
        z = i.zone or board
        i.x = rnd.uniform(z[0] + 3, z[2] - 3); i.y = rnd.uniform(z[1] + 3, z[3] - 3); i.rot = rnd.choice(i.rots)
    net_w = {}
    use = []
    for n, pins in nets.items():
        w = 0.0 if n == 'GND' else (0.25 if n.startswith('+') or n in ('VFUSE', 'VSW_IN', 'BATT_IN', 'VIN_LDO') else 1.0)
        if weights and n in weights: w = weights[n]
        if 2 <= len(pins) <= 40 and w > 0:
            use.append((n, w, [(r, p) for r, p in pins if r in by]))
    nets_of = {i.ref: [] for i in infos}
    for k, (n, w, pins) in enumerate(use):
        for r in {r for r, p in pins}:
            nets_of[r].append(k)

    def net_cost(k):
        n, w, pins = use[k]
        xs = []; ys = []
        for r, p in pins:
            i = by[r]
            if p in i.pads:
                x, y = i.pad(p)
                xs.append(x); ys.append(y)
        if len(xs) < 2: return 0.0
        return w * ((max(xs) - min(xs)) + (max(ys) - min(ys)))

    def part_cost(i):
        """Terms that depend only on part i's own position (overlap, zone, near)."""
        r = i.rect(margin=margin / 2)
        c = 0.0
        for o in infos:
            if o is i: continue
            if i.flip != o.flip and not (i.both or o.both): continue
            c += overlap(r, o.rect(margin=margin / 2)) * 25.0
        z = i.zone or board
        c += outside(r, z) * 40.0
        c += outside(r, board) * 60.0
        for (ar, ap, wt) in i.near:
            a = by[ar]
            if ap in a.pads:
                ax, ay = a.pad(ap)
                d = math.hypot(i.x - ax, i.y - ay)
                c += wt * max(0.0, d - 2.5)
        return c

    cur_nets = [net_cost(k) for k in range(len(use))]
    T0, T1 = 4.0, 0.03
    best = None
    for it in range(iters):
        T = T0 * (T1 / T0) ** (it / iters)
        if not movable:
            break
        i = rnd.choice(movable)
        old = (i.x, i.y, i.rot)
        ks = nets_of[i.ref]
        before = sum(cur_nets[k] for k in ks) + part_cost(i)
        m = rnd.random()
        if m < 0.12:
            i.rot = rnd.choice([r for r in i.rots if r != i.rot] or [i.rot])
        elif m < 0.17:
            z = i.zone or board
            i.x = rnd.uniform(z[0], z[2]); i.y = rnd.uniform(z[1], z[3])
        else:
            s = max(0.15, 8.0 * (T / T0) ** 0.5)
            i.x += rnd.gauss(0, s); i.y += rnd.gauss(0, s)
        new_n = [net_cost(k) for k in ks]
        after = sum(new_n) + part_cost(i)
        d = after - before
        if d <= 0 or rnd.random() < math.exp(-d / T):
            for k, v in zip(ks, new_n):
                cur_nets[k] = v
        else:
            i.x, i.y, i.rot = old
    # final: snap to 0.1 mm and report overlaps
    for i in movable:
        i.x, i.y = round(i.x, 1), round(i.y, 1)
    bad = []
    for a in range(len(infos)):
        for b in range(a + 1, len(infos)):
            if infos[a].flip != infos[b].flip and not (infos[a].both or infos[b].both): continue
            ov = overlap(infos[a].rect(), infos[b].rect())
            if ov > 0.05:
                bad.append((infos[a].ref, infos[b].ref, round(ov, 2)))
    wl = sum(net_cost(k) for k in range(len(use)))
    log(f'  placement: wirelength {wl:.0f} mm, {len(bad)} overlaps {bad[:30]}')
    return bad
