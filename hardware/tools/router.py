"""A small grid autorouter for two signal layers (top and bottom), with plane-net via stubs.

Distances are exact (pads are rectangles, tracks are segments, vias are discs); only the track centre-lines
sit on a grid. Failed nets are retried first in a new pass ("rip up everything and reorder")."""
import os, heapq, math, time
import numpy as np

class Pad:
    __slots__ = ('net', 'rect', 'layers', 'round', 'own', 'margin')
    def __init__(self, net, rect, layers, round_=False):
        self.net, self.rect, self.layers, self.round = net, rect, tuple(layers), round_
        self.own = rect
        self.margin = 0.0

class Router:
    def __init__(self, w, h, res=0.1, clear=0.15, via_d=0.6, via_hole=0.3, edge=0.45, widths=None, nlayers=2):
        self.W, self.H, self.res = w, h, res
        self.nx, self.ny = int(round(w / res)) + 1, int(round(h / res)) + 1
        self.clear, self.via_d, self.via_hole, self.edge = clear, via_d, via_hole, edge
        self.pads = []                  # Pad
        self.keepouts = []              # (rect, layers) no tracks, no vias
        self.nets = {}                  # name -> {'pads': [Pad], 'width': w, 'plane': None}
        self.segs = {}                  # net -> list of (layer, (x1, y1), (x2, y2), width)
        self.vias = {}                  # net -> list of (x, y)
        self.NL = 2
        self.stats = {}

    # ------------------------------------------------------------------ setup
    def add_pad(self, net, rect, layers, round_=False):
        p = Pad(net, rect, layers, round_)
        self.pads.append(p)
        if net:
            self.nets.setdefault(net, {'pads': [], 'width': 0.25, 'plane': None})['pads'].append(p)

    def add_keepout(self, rect, layers=(0, 1)):
        self.keepouts.append((rect, tuple(layers)))

    # ------------------------------------------------------------------ geometry helpers
    def _window(self, x1, y1, x2, y2):
        r = self.res
        i1 = max(0, int(math.floor(x1 / r))); i2 = min(self.nx - 1, int(math.ceil(x2 / r)))
        j1 = max(0, int(math.floor(y1 / r))); j2 = min(self.ny - 1, int(math.ceil(y2 / r)))
        return i1, i2, j1, j2

    def _block_rect(self, arr, rect, R, round_=False):
        x1, y1, x2, y2 = rect
        i1, i2, j1, j2 = self._window(x1 - R, y1 - R, x2 + R, y2 + R)
        if i1 > i2 or j1 > j2:
            return
        xs = np.arange(i1, i2 + 1) * self.res
        ys = np.arange(j1, j2 + 1) * self.res
        if round_:
            cx, cy, rad = (x1 + x2) / 2, (y1 + y2) / 2, (x2 - x1) / 2
            d = np.hypot(xs[:, None] - cx, ys[None, :] - cy) - rad
        else:
            dx = np.maximum(np.maximum(x1 - xs, xs - x2), 0)[:, None]
            dy = np.maximum(np.maximum(y1 - ys, ys - y2), 0)[None, :]
            d = np.hypot(dx, dy)
        arr[i1:i2 + 1, j1:j2 + 1] |= d < R - 1e-6

    def _block_seg(self, arr, a, b, R):
        x1, y1 = a; x2, y2 = b
        i1, i2, j1, j2 = self._window(min(x1, x2) - R, min(y1, y2) - R, max(x1, x2) + R, max(y1, y2) + R)
        if i1 > i2 or j1 > j2:
            return
        xs = (np.arange(i1, i2 + 1) * self.res)[:, None]
        ys = (np.arange(j1, j2 + 1) * self.res)[None, :]
        dx, dy = x2 - x1, y2 - y1
        L2 = dx * dx + dy * dy
        if L2 == 0:
            d = np.hypot(xs - x1, ys - y1)
        else:
            t = np.clip(((xs - x1) * dx + (ys - y1) * dy) / L2, 0, 1)
            d = np.hypot(xs - (x1 + t * dx), ys - (y1 + t * dy))
        arr[i1:i2 + 1, j1:j2 + 1] |= d < R - 1e-6

    def _masks(self, net, width):
        """(track_blocked[layer], via_blocked[layer]) boolean arrays for routing `net` with this width."""
        Rt, Rv = self.clear + width / 2, self.clear + self.via_d / 2
        tb = [np.zeros((self.nx, self.ny), bool) for _ in range(self.NL)]
        vb = [np.zeros((self.nx, self.ny), bool) for _ in range(self.NL)]
        for p in self.pads:
            if p.net == net:
                if len(p.layers) > 1 and p.layers[0] < self.NL:       # drilled pad of this net: keep vias away from its hole
                    for l in p.layers:
                        if l < self.NL:
                            self._block_rect(vb[l], p.rect, self.via_d / 2 + 0.25, p.round)
                elif min(p.rect[2] - p.rect[0], p.rect[3] - p.rect[1]) < 0.8:     # small SMD pad: no via on it
                    for l in p.layers:
                        if l < self.NL:
                            self._block_rect(vb[l], p.rect, self.via_d / 2 + 0.02, p.round)
                continue
            for l in p.layers:
                if l < self.NL:
                    self._block_rect(tb[l], p.rect, Rt + p.margin, p.round)
                    self._block_rect(vb[l], p.rect, Rv + p.margin, p.round)
        for rect, layers in self.keepouts:
            for l in layers:
                self._block_rect(tb[l], rect, width / 2)
                self._block_rect(vb[l], rect, self.via_d / 2)
        for n, segs in self.segs.items():
            if n == net:
                continue
            for (l, a, b, w2) in segs:
                self._block_seg(tb[l], a, b, Rt + w2 / 2)
                self._block_seg(vb[l], a, b, Rv + w2 / 2)
        for (x, y) in self.vias.get(net, []):                 # hole-to-hole spacing against own vias
            for l in range(self.NL):
                self._block_rect(vb[l], (x, y, x, y), self.via_d / 2 + 0.3, True)
        for n, vias in self.vias.items():
            if n == net:
                continue
            for (x, y) in vias:
                for l in range(self.NL):
                    self._block_rect(tb[l], (x, y, x, y), Rt + self.via_d / 2, True)
                    self._block_rect(vb[l], (x, y, x, y), Rv + self.via_d / 2, True)
        if getattr(self, 'circle', None):
            if not hasattr(self, '_rad'):
                cx, cy, rad = self.circle
                xs = (np.arange(self.nx) * self.res)[:, None]; ys = (np.arange(self.ny) * self.res)[None, :]
                self._rad = np.hypot(xs - cx, ys - cy)
            rad = self.circle[2]
            for l in range(self.NL):
                tb[l] |= self._rad > rad - self.edge - width / 2
                vb[l] |= self._rad > rad - self.edge - self.via_d / 2
        # board edge
        e = self.edge + width / 2
        ee = self.edge + self.via_d / 2
        ei, ej = int(math.ceil(e / self.res)), int(math.ceil(e / self.res))
        for l in range(self.NL):
            tb[l][:ei, :] = True; tb[l][-ei:, :] = True; tb[l][:, :ej] = True; tb[l][:, -ej:] = True
            k = int(math.ceil(ee / self.res))
            vb[l][:k, :] = True; vb[l][-k:, :] = True; vb[l][:, :k] = True; vb[l][:, -k:] = True
        return tb, vb

    def _pad_nodes(self, p, width=0.0):
        x1, y1, x2, y2 = p.own
        if width > 0:                       # the whole track body (not only its end point) should stay on the pad
            s = width / 2 - 0.06
            if s > 0:
                if x2 - x1 - 2 * s >= 0:
                    x1, x2 = x1 + s, x2 - s
                else:
                    x1 = x2 = (x1 + x2) / 2
                if y2 - y1 - 2 * s >= 0:
                    y1, y2 = y1 + s, y2 - s
                else:
                    y1 = y2 = (y1 + y2) / 2
        r = self.res
        i1, i2 = int(math.ceil(x1 / r - 1e-9)), int(math.floor(x2 / r + 1e-9))
        j1, j2 = int(math.ceil(y1 / r - 1e-9)), int(math.floor(y2 / r + 1e-9))
        nodes = [(i, j) for i in range(max(i1, 0), min(i2, self.nx - 1) + 1) for j in range(max(j1, 0), min(j2, self.ny - 1) + 1)]
        if not nodes:
            nodes = [(int(round((x1 + x2) / 2 / r)), int(round((y1 + y2) / 2 / r)))]
        return nodes

    # ------------------------------------------------------------------ A*
    def _astar(self, sources, goal_nodes, goal_layers_of, tb, vb, width, via_cost=14.0, bend=1.0, plane_goal=False,
               limit=250000, bbox=None):
        """sources: {(l,i,j)}; goal_nodes: set of (l,i,j) (ignored for plane_goal)."""
        nx, ny = self.nx, self.ny
        tbb = [a.tobytes() for a in tb]
        vbb = [a.tobytes() for a in vb]
        gx = gy = 0
        if goal_nodes:
            gi = [n[1] for n in goal_nodes]; gj = [n[2] for n in goal_nodes]
            gx, gy = sum(gi) / len(gi), sum(gj) / len(gj)
        HW = 3.5 if not plane_goal else 0.0
        heap = []
        best = {}
        parent = {}
        for (l, i, j) in sources:
            for d in range(5):
                s = (l, i, j, d)
                best[s] = 0.0
                heapq.heappush(heap, (HW * (abs(i - gx) + abs(j - gy)), 0.0, l, i, j, d))
        n_exp = 0
        DIRS = ((1, 0), (-1, 0), (0, 1), (0, -1))
        while heap:
            f, g, l, i, j, d = heapq.heappop(heap)
            if best.get((l, i, j, d), 1e18) < g - 1e-9:
                continue
            n_exp += 1
            if n_exp > limit:
                self.last_fail = 'limit'
                return None
            if not plane_goal and (l, i, j) in goal_nodes:
                return self._rebuild(parent, (l, i, j, d))
            # moves
            for k, (di, dj) in enumerate(DIRS):
                ni, nj = i + di, j + dj
                if ni < 0 or nj < 0 or ni >= nx or nj >= ny:
                    continue
                idx = ni * ny + nj
                if tbb[l][idx]:
                    # a goal node inside a blocked area can still be entered if it is a goal (pad of this net)
                    if (l, ni, nj) not in goal_nodes and (l, ni, nj) not in sources:
                        continue
                step = 1.0
                if d != 4 and d != k:
                    step += bend
                if (l == 0) == (k >= 2):          # top layer: prefer horizontal; bottom: prefer vertical
                    step += 0.05
                ng = g + step
                s = (l, ni, nj, k)
                if ng < best.get(s, 1e18):
                    best[s] = ng
                    parent[s] = (l, i, j, d)
                    heapq.heappush(heap, (ng + HW * (abs(ni - gx) + abs(nj - gy)), ng, l, ni, nj, k))
            # via
            idx = i * ny + j
            if not vbb[0][idx] and not vbb[1][idx]:
                ol = 1 - l
                if plane_goal:
                    return self._rebuild(parent, (l, i, j, d), via_at=(i, j))
                if tbb[ol][idx] and (ol, i, j) not in goal_nodes:
                    continue
                s = (ol, i, j, 4)
                ng = g + via_cost
                if ng < best.get(s, 1e18):
                    best[s] = ng
                    parent[s] = (l, i, j, d)
                    heapq.heappush(heap, (ng + HW * (abs(i - gx) + abs(j - gy)), ng, ol, i, j, 4))
        self.last_fail = 'unreachable'
        return None

    @staticmethod
    def _rebuild(parent, last, via_at=None):
        path = [(last[0], last[1], last[2])]
        s = last
        while s in parent:
            s = parent[s]
            path.append((s[0], s[1], s[2]))
        path.reverse()
        return path, via_at

    # ------------------------------------------------------------------ geometry from a path
    def _commit(self, net, path, width, via_at=None):
        r = self.res
        segs, vias = [], []
        i0 = 0
        pts = path
        # split into runs on one layer
        run = [pts[0]]
        runs = []
        for a, b in zip(pts, pts[1:]):
            if a[0] != b[0]:
                runs.append(run); run = [b]
                vias.append((b[1] * r, b[2] * r))
            else:
                run.append(b)
        runs.append(run)
        if via_at is not None:
            vias.append((via_at[0] * r, via_at[1] * r))
        for run in runs:
            l = run[0][0]
            if len(run) < 2:
                continue
            start = run[0]; prev = run[0]; direction = None
            for q in run[1:]:
                dirq = (q[1] - prev[1], q[2] - prev[2])
                if direction is None:
                    direction = dirq
                elif dirq != direction:
                    segs.append((l, (start[1] * r, start[2] * r), (prev[1] * r, prev[2] * r), width))
                    start = prev; direction = dirq
                prev = q
            segs.append((l, (start[1] * r, start[2] * r), (prev[1] * r, prev[2] * r), width))
        self.segs.setdefault(net, []).extend(self._neck_down(net, segs))
        self.vias.setdefault(net, []).extend(vias)

    def _neck_down(self, net, segs, neck=0.25, reach=0.8):
        """A wide track that ends on a pad narrower than the track gets a thin last stretch, so the copper stays on the pad."""
        out = []
        for (l, a, c, w) in segs:
            if w <= neck + 0.01 or not net:
                out.append((l, a, c, w)); continue
            L = math.hypot(c[0] - a[0], c[1] - a[1])
            if L < 1e-9:
                out.append((l, a, c, w)); continue
            cuts = []                                   # (start, end) along the segment that get the thin width
            for end, e in ((0, a), (1, c)):
                for p in self.nets[net]['pads']:
                    if l in p.layers and p.rect[0] - 0.02 <= e[0] <= p.rect[2] + 0.02 and p.rect[1] - 0.02 <= e[1] <= p.rect[3] + 0.02 \
                            and min(p.rect[2] - p.rect[0], p.rect[3] - p.rect[1]) < w + 0.25:
                        n = min(L, reach)
                        cuts.append((0.0, n) if end == 0 else (L - n, L))
                        break
            if not cuts:
                out.append((l, a, c, w)); continue
            marks = sorted({0.0, L} | {v for cut in cuts for v in cut})
            for s, t in zip(marks, marks[1:]):
                if t - s < 1e-9:
                    continue
                mid = (s + t) / 2
                thin = any(x0 - 1e-9 <= mid <= x1 + 1e-9 for (x0, x1) in cuts)
                pa = (a[0] + (c[0] - a[0]) * s / L, a[1] + (c[1] - a[1]) * s / L)
                pc = (a[0] + (c[0] - a[0]) * t / L, a[1] + (c[1] - a[1]) * t / L)
                out.append((l, (round(pa[0], 4), round(pa[1], 4)), (round(pc[0], 4), round(pc[1], 4)), neck if thin else w))
        return out

    # ------------------------------------------------------------------ nets
    def route_net(self, net, widths):
        """Connect all pads of `net`. widths: widths to try in order. Returns True on success."""
        info = self.nets[net]
        pads = [p for p in info['pads']]
        if len(pads) < 2:
            return True
        k = 0
        while k < len(widths):
            width = widths[k]
            self.segs.pop(net, None); self.vias.pop(net, None)
            tb, vb = self._masks(net, width)
            self.last_w = width
            ok = self._route_with(net, pads, width, tb, vb)
            if ok:
                return True
            # a search that ran out of expansions will not do better at a width in between: go to the narrowest
            k = len(widths) - 1 if (getattr(self, 'last_fail', '') == 'limit' and k < len(widths) - 1) else k + 1
        self.segs.pop(net, None); self.vias.pop(net, None)
        return False

    def _pad_state(self, p, width=0.0):
        return {(l, i, j) for l in p.layers if l < self.NL for (i, j) in self._pad_nodes(p, width)}

    def _route_with(self, net, pads, width, tb, vb):
        r = self.res
        # start from the pad closest to the others' centroid
        cx = sum((p.rect[0] + p.rect[2]) / 2 for p in pads) / len(pads)
        cy = sum((p.rect[1] + p.rect[3]) / 2 for p in pads) / len(pads)
        pads = sorted(pads, key=lambda p: math.hypot((p.rect[0] + p.rect[2]) / 2 - cx, (p.rect[1] + p.rect[3]) / 2 - cy))
        tree = set(self._pad_state(pads[0], width))
        todo = pads[1:]
        # the tree's own metal is free for this net: clear blocked flags on its pad nodes
        def unblock(nodes):
            for (l, i, j) in nodes:
                tb[l][i, j] = False
        unblock(tree)
        # tracks of this net (so far) are passable
        while todo:
            def dist(p):
                px, py = (p.rect[0] + p.rect[2]) / 2, (p.rect[1] + p.rect[3]) / 2
                return min(abs(px - i * r) + abs(py - j * r) for (l, i, j) in list(tree)[::max(1, len(tree) // 60)])
            todo.sort(key=dist)
            p = todo.pop(0)
            goal = self._pad_state(p, width)
            unblock(goal)
            span = max(abs(px - qx) + abs(py - qy) for (px, py) in [((p.rect[0] + p.rect[2]) / 2, (p.rect[1] + p.rect[3]) / 2)]
                       for (qx, qy) in [(cx, cy)])
            res = self._astar(tree, goal, None, tb, vb, width, limit=int(250000 * (1 + min(span, 120) / 50.0)) * (1 if len(pads) < 8 else 2))
            if res is None:
                self.last_pad = p
                return False
            path, _ = res
            nv = len(self.vias.get(net, []))
            self._commit(net, path, width)
            for (x, y) in self.vias.get(net, [])[nv:]:
                for l in range(self.NL):
                    self._block_rect(vb[l], (x, y, x, y), self.via_d / 2 + 0.3, True)
            # add path nodes to the tree and unblock them (same net)
            for node in path:
                tree.add(node)
            tree |= goal
            for (l, i, j) in path:
                tb[l][i, j] = False
        return True

    def _reachable(self, tb, vb, src, goal):
        """Flood-fill check (free copper areas on both layers, joined where a via fits)."""
        from scipy import ndimage
        labs, counts = [], []
        for l in range(self.NL):
            lab, n = ndimage.label(~tb[l])
            labs.append(lab); counts.append(n)
        parent = list(range(counts[0] + counts[1] + 2))
        def find(a):
            while parent[a] != a:
                parent[a] = parent[parent[a]]
                a = parent[a]
            return a
        both = (~tb[0]) & (~tb[1]) & (~vb[0]) & (~vb[1])
        a = labs[0][both]; c = labs[1][both] + counts[0]
        if a.size:
            pairs = np.unique(np.stack([a, c], 1), axis=0)
            for x, y in pairs:
                rx, ry = find(int(x)), find(int(y))
                if rx != ry:
                    parent[rx] = ry
        def roots(nodes):
            out = set()
            for (l, i, j) in nodes:
                v = labs[l][i, j]
                if v:
                    out.add(find(int(v) + (counts[0] if l else 0)))
            return out
        return bool(roots(src) & roots(goal))

    def plane_stubs(self, net, widths=(0.25, 0.2), skip_layer=None):
        """Every SMD pad of a plane net gets a short track to a via. Returns list of pads that failed."""
        failed = []
        for p in self.nets[net]['pads']:
            if len(p.layers) > 1 or p.layers[0] >= self.NL or p.layers[0] == skip_layer:
                continue                     # through-hole pads reach the plane themselves
            ok = False
            for width in widths:
                tb, vb = self._masks(net, width)
                for (vx, vy) in self.vias.get(net, []):
                    for l in range(self.NL):
                        self._block_rect(vb[l], (vx, vy, vx, vy), self.via_d + self.clear, True)
                for (l, a, c, w) in self.segs.get(net, []):
                    for k in range(self.NL):
                        self._block_seg(vb[k], a, c, self.via_d / 2 + w / 2 + self.clear)
                src = self._pad_state(p, width)
                for (l, i, j) in src:
                    tb[l][i, j] = False
                    # a via on the pad itself is allowed when the pad is big enough
                res = self._astar(src, set(), None, tb, vb, width, plane_goal=True, limit=60000)
                if res:
                    path, via_at = res
                    self._commit(net, path, width, via_at)
                    ok = True
                    break
            if not ok:
                failed.append(p)
        return failed

    def stitch_vias(self, net, pitch=6.0):
        """Ground stitching vias on a lattice wherever a via fits."""
        tb, vb = self._masks(net, 0.25)
        n = 0
        r = self.res
        for (x, y) in self.vias.get(net, []):
            for l in range(self.NL):
                self._block_rect(vb[l], (x, y, x, y), self.via_d + self.clear + 0.1, True)
        for (l, a, c, w) in self.segs.get(net, []):
            self._block_seg(vb[l], a, c, self.via_d / 2 + w / 2 + self.clear)
            self._block_seg(vb[1 - l], a, c, self.via_d / 2 + w / 2 + self.clear)
        y = pitch / 2
        while y < self.H:
            x = pitch / 2
            while x < self.W:
                i, j = int(round(x / r)), int(round(y / r))
                for di in range(-6, 7, 2):
                    done = False
                    for dj in range(-6, 7, 2):
                        ii, jj = i + di, j + dj
                        if 0 <= ii < self.nx and 0 <= jj < self.ny and not vb[0][ii, jj] and not vb[1][ii, jj]:
                            self.vias.setdefault(net, []).append((ii * r, jj * r))
                            self._block_rect(vb[0], (ii * r, jj * r, ii * r, jj * r), self.via_d + self.clear * 2, True)
                            self._block_rect(vb[1], (ii * r, jj * r, ii * r, jj * r), self.via_d + self.clear * 2, True)
                            n += 1; done = True
                            break
                    if done: break
                x += pitch
            y += pitch
        return n

    def _blockers(self, net, radius=3.0):
        """Routed nets (and plane stubs) that have copper near the pads of `net`."""
        rects = [(p.rect[0] - radius, p.rect[1] - radius, p.rect[2] + radius, p.rect[3] + radius) for p in self.nets[net]['pads']]
        def hit(x1, y1, x2, y2):
            return any(not (x2 < a or x1 > c or y2 < b or y1 > d) for (a, b, c, d) in rects)
        out = []
        for m in list(self.segs) + [v for v in self.vias if v not in self.segs]:
            if m == net or m in getattr(self, 'plane_nets', ()):
                continue
            ok = any(hit(min(a[0], b[0]), min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1])) for (l, a, b, w) in self.segs.get(m, []))
            ok = ok or any(hit(x, y, x, y) for (x, y) in self.vias.get(m, []))
            if ok and m not in out:
                out.append(m)
        return out

    def route_all(self, plane_nets, widths_of, passes=6, log=print, skip_layer=None, ripups=2):
        self.plane_nets = set(plane_nets)
        names = [n for n in self.nets if n not in plane_nets and len(self.nets[n]['pads']) >= 2]
        def span(n):
            ps = self.nets[n]['pads']
            xs = [(p.rect[0] + p.rect[2]) / 2 for p in ps]; ys = [(p.rect[1] + p.rect[3]) / 2 for p in ps]
            return (max(xs) - min(xs)) + (max(ys) - min(ys))
        order = sorted(names, key=lambda n: (-(widths_of(n)[0] > 0.3), span(n)))
        failed = []
        def sk(pn):
            return skip_layer.get(pn) if isinstance(skip_layer, dict) else skip_layer
        def do(item):
            if item in plane_nets:
                return not self.plane_stubs(item, skip_layer=sk(item))
            return self.route_net(item, widths_of(item))
        for rnd in range(passes):
            self.segs.clear(); self.vias.clear()
            fails = []
            t0 = time.time()
            queue = (list(order) + list(plane_nets)) if not (os.environ.get('PLANE_FIRST') or getattr(self, 'plane_first', False)) else (list(plane_nets) + list(order))
            rip = {}
            while queue:
                n = queue.pop(0)
                if do(n):
                    continue
                reason = getattr(self, 'last_fail', '')
                if n not in plane_nets and rip.get(n, 0) < ripups:
                    rip[n] = rip.get(n, 0) + 1
                    blockers = self._blockers(n)
                    saved = {m: (self.segs.pop(m, None), self.vias.pop(m, None)) for m in blockers}
                    if blockers and do(n):
                        log(f'    rip-up for {n}: rerouting {blockers}')
                        queue = blockers + queue
                        continue
                    for m, (s, v) in saved.items():
                        if s is not None: self.segs[m] = s
                        if v is not None: self.vias[m] = v
                fails.append((n, None))
                lp = getattr(self, 'last_pad', None)
                where = f' pad at ({(lp.rect[0] + lp.rect[2]) / 2:.1f}, {(lp.rect[1] + lp.rect[3]) / 2:.1f})' if lp is not None else ''
                log(f'    failed: {n} ({len(self.nets[n]["pads"])} pads) {reason} width {getattr(self, "last_w", "")}{where}')
            log(f'  pass {rnd + 1}: {len(fails)} failures, {time.time() - t0:.0f} s')
            failed = fails
            if not fails:
                break
            bad = [n for n, p in fails if not str(n).startswith('plane:')]
            order = bad + [n for n in order if n not in bad]
        return failed
