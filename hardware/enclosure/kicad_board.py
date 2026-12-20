"""Reads what a case needs from a KiCad 7 board file: the outline, the mounting holes and every part's
position, size and height. Plain text parsing, KiCad itself is not needed.

Coordinates: KiCad's (x right, y down, mm) are turned into case coordinates (x right, y UP) with the
middle of the board outline at (0, 0), so the top view of the board and the top view of the case agree.
"""
import math
import re

# ---------------------------------------------------------------- s-expression reader
_TOK = re.compile(r'\(|\)|"(?:[^"\\]|\\.)*"|[^\s()"]+')


def parse_sexp(text):
    stack = [[]]
    for m in _TOK.finditer(text):
        s = m.group(0)
        if s == '(':
            stack.append([])
        elif s == ')':
            x = stack.pop()
            stack[-1].append(x)
        elif s[0] == '"':
            stack[-1].append(s[1:-1])
        else:
            stack[-1].append(s)
    return stack[0][0]


def kids(node, key):
    return [c for c in node if isinstance(c, list) and c and c[0] == key]


def kid(node, key):
    k = kids(node, key)
    return k[0] if k else None


def _rot(px, py, deg):
    """A point of a footprint (y down) turned counter-clockwise by deg as seen on the screen."""
    a = math.radians(deg)
    return px * math.cos(a) + py * math.sin(a), -px * math.sin(a) + py * math.cos(a)


# ---------------------------------------------------------------- heights
# How high a part stands above the top face of the board (mm). Modules use the heights of the 3D models in
# hardware/tools/modfp.py. The JST XH plug with its wire bend and the screw terminals are the tall ones.
# Everything is an envelope, not a measurement: check it against the parts you buy.
HEIGHTS = [
    ('TerminalBlock_Phoenix', 10.0),
    ('JST_XH', 16.0),                      # header 7 mm, plug on it ~12 mm, wires leave upward and bend
    ('USB_C_Receptacle', 3.3),
    ('SW_SPST_TL3342', 2.6),
    ('PinHeader_1x02', 8.6),               # with a jumper on it
    ('CP_Elec_10x10.5', 10.5),
    ('CP_Elec_6.3x7.7', 7.7),
    ('ESP32-C3-MINI-1', 3.3),
    ('ST_VL53L0X', 1.2),
    ('Module_ESP32-C3_SuperMini', 13.1),
    ('Module_MAX98357A', 14.7),
    ('Module_VL53L0X', 11.1),
    ('Module_RS485_TTL', 11.9),
    ('Module_MOSFET_switch', 13.2),
    ('Module_LevelShifter_4ch', 10.1),
    ('Module_Buck_LM2596', 14.0),
    ('Module_7seg_digit_1x10', 11.1),
    ('DIP-', 9.0),                         # socket and chip
    ('D_SMC', 2.6), ('D_SMA', 2.4), ('Fuse_1812', 2.0), ('L_', 5.0),
    ('LED_', 1.4), ('R_', 0.8), ('C_', 1.8), ('SOIC', 1.8), ('SOT', 1.2), ('TSOT', 1.0), ('TQFN', 1.0),
]


def height_of(name):
    for prefix, h in HEIGHTS:
        if name.startswith(prefix):
            return h
    return 3.0


class Part:
    def __init__(self, board, ref, value, name, fx, fy, rot, layer, bbox, nets):
        self.board = board
        self.ref, self.value, self.name = ref, value, name
        self.fx, self.fy = fx, fy                       # KiCad position of the footprint
        self.x, self.y = board.to_case(fx, fy)
        self.rot, self.layer = rot, layer
        self.bbox = bbox            # (x1, y1, x2, y2) in case coordinates
        self.nets = nets
        self.height = height_of(name)

    def local(self, lx, ly):
        """A point given in the footprint's own drawing (KiCad's y down) as a point of the case."""
        rx, ry = _rot(lx, ly, self.rot)
        return self.board.to_case(self.fx + rx, self.fy + ry)

    def __repr__(self):
        return f'<{self.ref} {self.value!r} {self.name} ({self.x:.1f},{self.y:.1f}) h={self.height}>'


class Board:
    def __init__(self, path):
        t = parse_sexp(open(path).read())
        self.path = path
        # outline: the bounding box of everything on Edge.Cuts
        xs, ys = [], []
        for c in t:
            if isinstance(c, list) and c and c[0] in ('gr_line', 'gr_rect', 'gr_arc', 'gr_circle'):
                lay = kid(c, 'layer')
                if lay and lay[1] == 'Edge.Cuts':
                    for k in ('start', 'end', 'mid', 'center'):
                        p = kid(c, k)
                        if p:
                            xs.append(float(p[1])); ys.append(float(p[2]))
        self.x1, self.x2, self.y1, self.y2 = min(xs), max(xs), min(ys), max(ys)
        self.cx, self.cy = (self.x1 + self.x2) / 2, (self.y1 + self.y2) / 2
        self.w, self.d = self.x2 - self.x1, self.y2 - self.y1
        self.holes = []             # (x, y, drill) in case coordinates
        self.parts = []
        for c in t:
            if not (isinstance(c, list) and c and c[0] == 'footprint'):
                continue
            name = c[1]
            at = kid(c, 'at')
            fx, fy = float(at[1]), float(at[2])
            frot = float(at[3]) if len(at) > 3 else 0.0
            layer = kid(c, 'layer')[1]
            if name.startswith('MountingHole'):
                m = re.search(r'([\d.]+)mm', name)
                self.holes.append((*self.to_case(fx, fy), float(m.group(1)) if m else 3.2))
                continue
            ref = val = ''
            for p in kids(c, 'fp_text'):
                if p[1] == 'reference':
                    ref = p[2]
                elif p[1] == 'value':
                    val = p[2]
            pts = []
            for e in c:                                      # courtyard first
                if isinstance(e, list) and e and e[0] in ('fp_line', 'fp_rect', 'fp_circle', 'fp_poly'):
                    lay = kid(e, 'layer')
                    if lay and lay[1] in ('F.CrtYd', 'B.CrtYd'):
                        for k in ('start', 'end', 'center'):
                            p = kid(e, k)
                            if p:
                                pts.append((float(p[1]), float(p[2])))
                        pl = kid(e, 'pts')
                        if pl:
                            for q in kids(pl, 'xy'):
                                pts.append((float(q[1]), float(q[2])))
            nets = []
            padpts = []
            for p in kids(c, 'pad'):
                pa = kid(p, 'at'); sz = kid(p, 'size')
                if pa and sz:
                    px, py = float(pa[1]), float(pa[2])
                    prot = float(pa[3]) if len(pa) > 3 else 0.0
                    w, h = float(sz[1]), float(sz[2])
                    # pad angles in the file already include the footprint's own turn
                    if round((prot - frot) / 90) % 2:
                        w, h = h, w
                    for sx in (-1, 1):
                        for sy in (-1, 1):
                            padpts.append((px + sx * w / 2, py + sy * h / 2))
                n = kid(p, 'net')
                if n and len(n) > 2:
                    nets.append(n[2])
            pts = pts or padpts
            if not pts:
                continue
            cs = [self.to_case(*(lambda r: (fx + r[0], fy + r[1]))(_rot(px, py, frot))) for px, py in pts]
            bbox = (min(p[0] for p in cs), min(p[1] for p in cs), max(p[0] for p in cs), max(p[1] for p in cs))
            self.parts.append(Part(self, ref, val, name, fx, fy, frot, layer, bbox, sorted(set(nets))))

    def to_case(self, x, y):
        return x - self.cx, -(y - self.cy)

    def find(self, prefix):
        return [p for p in self.parts if p.name.startswith(prefix)]

    @property
    def tallest(self):
        return max((p.height for p in self.parts if p.layer == 'F.Cu'), default=0.0)


if __name__ == '__main__':
    import sys
    b = Board(sys.argv[1])
    print(f'outline {b.w:.1f} x {b.d:.1f}, holes {b.holes}')
    for p in b.parts:
        if p.height >= 2.5:
            print(p, [round(v, 1) for v in p.bbox])
