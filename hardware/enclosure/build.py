"""3D-printable cases for the DetBMX boards, made to fit the boards of ../modular and ../raw.

    python3 build.py                       # every device of both variants
    python3 build.py raw gate_controller   # one

Needs CadQuery (pip install cadquery). Writes, per device, the printable parts as STL and STEP, plus case.json
(sizes, screws, the place of every part in the assembled case, the board and its tall parts) which the website
reads for its 3D view. All sizes are read from the KiCad board files (outline, mounting holes, connectors, heights).

What a case is: a tray (floor, walls, four standoffs under the board's M3 holes, one opening per connector) and a
lid. Four long M3 screws go through the lid, through hollow pillars under it, through the board's mounting holes
and into the standoffs, so the same screws hold the board and close the case.
"""
import json
import math
import os
import sys

import cadquery as cq

from kicad_board import Board, _rot

HERE = os.path.dirname(os.path.abspath(__file__))
HW = os.path.dirname(HERE)

# ---------------------------------------------------------------- numbers you may want to change (mm)
WALL = 2.4            # side walls
FLOOR = 2.4
LID_T = 3.2           # lid plate
STAND = 5.0           # board standoffs: room for the solder tails under the board
PCB_T = 1.6
CLEAR = 2.0           # gap between the board edge and the wall
R_OUT = 4.0           # corner radius of the outside
PILLAR_OD = 7.0       # standoff and lid pillar
TAP = 2.7             # hole for a self-tapping M3 screw in the standoff
THRU = 3.4            # M3 clearance hole
CBORE_D, CBORE_H = 6.4, 2.4     # recess for the screw head
LIP_W, LIP_H, LIP_GAP = 1.6, 3.0, 0.25   # the rim of the lid that sits inside the walls
HEAD_ROOM = 2.0       # air above the tallest part
SPEAKER_D, SPEAKER_T = 40.0, 6.0   # round speaker of the gate controller (change to your speaker)
RING_D = {'modular': 37.0, 'raw': 60.0}   # LED ring: the raw ring board is 60 mm round, a 12 LED ring module is about 37 mm
TIER_H = 30.0
SCREWS = [6, 8, 10, 12, 16, 20, 25, 30, 35, 40, 45, 50, 60]

# above the top face of the board: the opening for each kind of connector (z from, z to)
PORT_Z = {'terminal': (0.3, 10.8), 'jst': (1.5, 14.0), 'usb_board': (-2.5, 6.5), 'usb_module': (7.2, 15.8)}

DEVICES = {
    'gate_controller': dict(title='GATE CONTROLLER', speaker=True),
    'light_indicator': dict(title='LIGHT INDICATOR', tower=True),
    'display_unit': dict(title='TIMER DISPLAY', digits=True),
    'checkpoint': dict(title='CHECKPOINT', tof=True, tripod=True),
}
BOARD_DIR = {'modular': 'modular', 'raw': 'raw'}
# what is engraved under each opening (the board's own names, shortened to fit)
SHORT = {'BATTERY 3S': 'BAT', 'POWER SWITCH': 'SWITCH', 'VOLUME DOWN': 'VOL-', 'VOLUME UP': 'VOL+', 'MAGNET 12V': 'MAGNET',
         'A / B / GND': 'A B GND', 'PEDAL': 'PEDAL', 'SPEAKER': 'SPEAKER', 'RINGS': 'RINGS'}


# ---------------------------------------------------------------- small solids
def rrect(w, d, z0, h, r):
    s = cq.Workplane('XY').workplane(offset=z0).rect(w, d).extrude(h)
    return s.edges('|Z').fillet(r) if r > 0 else s


def cyl(x, y, z0, h, d):
    return cq.Workplane('XY').workplane(offset=z0).center(x, y).circle(d / 2).extrude(h)


def box(x1, y1, z1, x2, y2, z2):
    return cq.Workplane('XY').box(x2 - x1, y2 - y1, z2 - z1, centered=False).translate((x1, y1, z1))


def hexnut(x, y, z0, h, across_flats=5.6):
    d = across_flats / math.cos(math.radians(30))
    return cq.Workplane('XY').workplane(offset=z0).center(x, y).polygon(6, d).extrude(h)


SKIPPED_TEXT = []


def mesh_is_closed(solid):
    """Mesh the solid like the STL export does and see whether the mesh is closed (OpenCascade sometimes makes a valid
    solid whose mesh has a gap, mostly around engraved text)."""
    import tempfile
    import trimesh
    f = tempfile.mktemp(suffix='.stl')
    try:
        cq.exporters.export(solid, f, tolerance=0.05, angularTolerance=0.25)
        return trimesh.load(f).is_watertight
    finally:
        if os.path.exists(f):
            os.remove(f)


def text_cut(solid, txt, size, origin, xdir, normal, depth=0.5):
    """Engrave text into a face. The cut starts 0.02 mm outside the face (starting exactly on it makes OpenCascade
    produce an invalid solid on some faces). The result must be a valid solid with a closed mesh: if not, the text is
    moved by a few hundredths of a millimetre and tried again. A label that never works is left out (and listed)."""
    n = math.sqrt(sum(v * v for v in normal))
    nz = [v / n for v in normal]
    up = (nz[1] * xdir[2] - nz[2] * xdir[1], nz[2] * xdir[0] - nz[0] * xdir[2], nz[0] * xdir[1] - nz[1] * xdir[0])   # normal x xdir
    for k, shift in enumerate((0.0, 0.07, -0.07, 0.14, -0.14, 0.21, -0.21)):
        o = tuple(origin[i] + nz[i] * 0.02 + up[i] * shift for i in range(3))
        plane = cq.Plane(origin=o, xDir=xdir, normal=normal)
        t = cq.Workplane(plane).text(txt, size, -(depth + 0.02), combine=False, halign='center', valign='center')
        r = solid.cut(t)
        if r.val().isValid() and mesh_is_closed(r):
            return r
    SKIPPED_TEXT.append(txt)
    return solid


def vol(w):
    return w.val().Volume()


# ---------------------------------------------------------------- what the board needs from the case
WALLS = {'+x': (1, 0), '-x': (-1, 0), '+y': (0, 1), '-y': (0, -1)}


def wall_distances(b, bbox):
    x1, y1, x2, y2 = bbox
    return {'+x': b.w / 2 - x2, '-x': x1 + b.w / 2, '+y': b.d / 2 - y2, '-y': y1 + b.d / 2}


class Opening:
    def __init__(self, label, wall, t, width, z, kind):
        self.label, self.wall, self.t, self.width, self.z, self.kind = label, wall, t, width, z, kind

    def as_json(self):
        return dict(label=self.label, wall=self.wall, at=round(self.t, 2), width=round(self.width, 2),
                    z=[round(v, 2) for v in self.z], kind=self.kind)


def find_openings(b, dev, notes):
    """One opening in a wall for every connector that sits near an edge."""
    out = []
    internal_speaker = dev.get('speaker')
    for p in b.parts:
        if p.layer != 'F.Cu':
            continue
        n = p.name
        if n.startswith('TerminalBlock') or n.startswith('JST_XH'):
            if internal_speaker and p.value == 'SPEAKER':
                continue                                   # the speaker sits in the lid
            if p.value in ('RINGS',) and dev.get('tower'):
                continue                                   # the ring cable goes up through the lid
            kind = 'terminal' if n.startswith('Terminal') else 'jst'
            dist = wall_distances(b, p.bbox)
            wall = min(dist, key=dist.get)
            if dist[wall] > 9.0:
                notes.append(dict(k='far', value=p.value, ref=p.ref, mm=round(dist[wall])))
                continue
            ext = (p.bbox[2] - p.bbox[0]) if wall[1] == 'y' else (p.bbox[3] - p.bbox[1])
            t = (p.bbox[0] + p.bbox[2]) / 2 if wall[1] == 'y' else (p.bbox[1] + p.bbox[3]) / 2
            out.append(Opening(SHORT.get(p.value, p.value), wall, t, ext + (2.5 if kind == 'terminal' else 4.0), PORT_Z[kind], kind))
        elif n.startswith('USB_C_Receptacle'):
            dist = wall_distances(b, p.bbox)
            wall = min(dist, key=dist.get)
            t = (p.bbox[0] + p.bbox[2]) / 2 if wall[1] == 'y' else (p.bbox[1] + p.bbox[3]) / 2
            out.append(Opening('USB-C', wall, t, 13.4, PORT_Z['usb_board'], 'usb'))
        elif n.startswith('Module_ESP32-C3_SuperMini'):
            # the USB-C end of the module points to local -y (KiCad), i.e. +y in case coordinates, turned by the module's rotation
            dx, dy = _rot(0, -1, p.rot)
            dx, dy = dx, -dy
            wall = max(WALLS, key=lambda k: WALLS[k][0] * dx + WALLS[k][1] * dy)
            ux, uy = p.local(0, -11.3)                    # the tip of the USB-C shell
            gap = wall_distances(b, (ux, uy, ux, uy))[wall]
            if gap <= 9.0:
                t = ux if wall[1] == 'y' else uy
                out.append(Opening('USB-C', wall, t, 13.4, PORT_Z['usb_module'], 'usb'))
            else:
                # the module's USB-C faces into the board: no straight opening is possible
                dist = wall_distances(b, p.bbox)
                w2 = min(dist, key=dist.get)
                t = (p.bbox[0] + p.bbox[2]) / 2 if w2[1] == 'y' else (p.bbox[1] + p.bbox[3]) / 2
                out.append(Opening('USB-C extension', w2, t, 13.4, PORT_Z['usb_module'], 'usb'))
                notes.append(dict(k='usbext', ref=p.ref, mm=round(gap), wall=w2))
    return out


# ---------------------------------------------------------------- the case
class Case:
    def __init__(self, variant, device):
        self.variant, self.device = variant, device
        self.dev = DEVICES[device]
        self.board = b = Board(os.path.join(HW, variant, device, f'{device}.kicad_pcb'))
        self.notes = []
        self.openings = find_openings(b, self.dev, self.notes)
        # --- sizes
        tallest = max((p.height for p in b.parts if p.layer == 'F.Cu'), default=0)
        self.min_ext = (0.0, 0.0)
        if self.dev.get('tower'):
            self.ring_d = RING_D[variant]
            self.tier_od = self.ring_d + 12 + 2 * 1.6
            self.min_ext = (0.0, self.tier_od + 1.0)
        iw, idp = b.w + 2 * CLEAR, b.d + 2 * CLEAR
        ew, ed = max(iw + 2 * WALL, self.min_ext[0]), max(idp + 2 * WALL, self.min_ext[1])
        self.iw, self.id = ew - 2 * WALL, ed - 2 * WALL
        self.ew, self.ed = ew, ed
        self.pcb_top = FLOOR + STAND + PCB_T
        inner_h = tallest + HEAD_ROOM
        self.speaker = None
        if self.dev.get('speaker'):
            self.speaker = self.place_speaker()
            inner_h = max(inner_h, self.speaker['under'] + SPEAKER_T + 1.5)
        self.inner_h = round(inner_h, 1)
        self.tray_h = self.pcb_top + self.inner_h
        self.lid_top = self.tray_h + LID_T

    # ---- gate: where the speaker goes (lowest parts underneath, away from pillars, walls and the title)
    def place_speaker(self):
        b = self.board
        R = SPEAKER_D / 2 + 2.4
        best = None
        parts = [p for p in b.parts if p.layer == 'F.Cu']
        for ix in range(-40, 41):
            for iy in range(-40, 41):
                x, y = ix * 1.5, iy * 1.5
                if abs(x) > self.ew / 2 - R - 2 or abs(y) > self.ed / 2 - R - 2:
                    continue
                if y < -self.ed / 2 + R + 12:                   # strip kept for the title
                    continue
                if any(math.hypot(x - hx, y - hy) < R + PILLAR_OD / 2 + 1.5 for hx, hy, _ in b.holes):
                    continue
                under = 0.0
                for p in parts:
                    x1, y1, x2, y2 = p.bbox
                    nx, ny = min(max(x, x1), x2), min(max(y, y1), y2)
                    if math.hypot(x - nx, y - ny) < R:
                        under = max(under, p.height)
                key = (round(under, 1), math.hypot(x, y))
                if best is None or key < best[0]:
                    best = (key, x, y, under)
        if best is None:
            raise RuntimeError('no room for the speaker')
        return dict(x=best[1], y=best[2], under=best[3], d=SPEAKER_D)

    # ---- helpers for walls
    def wall_cut(self, o):
        """A box through the wall and the lid's rim for an opening."""
        z1 = self.pcb_top + o.z[0]
        z2 = min(self.pcb_top + o.z[1], self.tray_h - 2.0)
        h = o.width / 2
        ix, iy, ox, oy = self.iw / 2 - 2.5, self.id / 2 - 2.5, self.ew / 2 + 1.0, self.ed / 2 + 1.0
        if o.wall == '+x':
            return box(ix, o.t - h, z1, ox, o.t + h, z2)
        if o.wall == '-x':
            return box(-ox, o.t - h, z1, -ix, o.t + h, z2)
        if o.wall == '+y':
            return box(o.t - h, iy, z1, o.t + h, oy, z2)
        return box(o.t - h, -oy, z1, o.t + h, -iy, z2)

    def label_wall(self, solid, o, txt):
        dx, dy = WALLS[o.wall]
        z = FLOOR + 1.8
        if o.wall == '+y':
            return text_cut(solid, txt, 2.6, (o.t, self.ed / 2, z), (-1, 0, 0), (0, 1, 0), 0.4)
        if o.wall == '-y':
            return text_cut(solid, txt, 2.6, (o.t, -self.ed / 2, z), (1, 0, 0), (0, -1, 0), 0.4)
        if o.wall == '+x':
            return text_cut(solid, txt, 2.6, (self.ew / 2, o.t, z), (0, 1, 0), (1, 0, 0), 0.4)
        return text_cut(solid, txt, 2.6, (-self.ew / 2, o.t, z), (0, -1, 0), (-1, 0, 0), 0.4)

    # ---- tray
    def tray(self):
        b = self.board
        ext = rrect(self.ew, self.ed, 0, self.tray_h, R_OUT)
        try:
            ext = ext.faces('<Z').edges().fillet(1.2)
        except Exception:
            pass
        cavity = rrect(self.iw, self.id, FLOOR, self.tray_h, max(R_OUT - WALL, 0.5))
        t = ext.cut(cavity)
        for hx, hy, _ in b.holes:
            t = t.union(cyl(hx, hy, FLOOR - 0.05, STAND + 0.05, PILLAR_OD))
            t = t.cut(cyl(hx, hy, 1.2, FLOOR + STAND, TAP))
        for o in self.openings:
            t = t.cut(self.wall_cut(o))
        for o in self.openings:
            if o.kind in ('terminal', 'jst', 'usb'):
                t = self.label_wall(t, o, o.label)
        if self.dev.get('tripod'):
            t = t.union(cyl(0, 0, -4.4, 4.5, 20.0))
            for sx in (-1, 1):
                for sy in (-1, 1):
                    t = t.union(cyl(sx * (self.ew / 2 - 9), sy * (self.ed / 2 - 9), -4.4, 4.5, 11.0))
            t = t.cut(hexnut(0, 0, -4.4, 5.8, 11.2))        # 1/4"-20 nut: 7/16" across the flats
        return t

    # ---- lid
    def lid(self):
        b = self.board
        z0 = self.tray_h
        plate = rrect(self.ew, self.ed, z0, LID_T, R_OUT)
        try:
            plate = plate.faces('>Z').edges().fillet(1.0)
        except Exception:
            pass
        lw, ld = self.iw - 2 * LIP_GAP, self.id - 2 * LIP_GAP
        rr = max(R_OUT - WALL - LIP_GAP, 0.5)
        lip = rrect(lw, ld, z0 - LIP_H, LIP_H + 0.01, rr).cut(rrect(lw - 2 * LIP_W, ld - 2 * LIP_W, z0 - LIP_H - 1, LIP_H + 2, max(rr - LIP_W, 0.3)))
        for o in self.openings:
            lip = lip.cut(self.wall_cut(o))
        lid = plate.union(lip)
        for hx, hy, _ in b.holes:
            lid = lid.union(cyl(hx, hy, self.pcb_top + 0.3, z0 - self.pcb_top - 0.3 + 0.05, PILLAR_OD))
        for hx, hy, _ in b.holes:
            lid = lid.cut(cyl(hx, hy, self.pcb_top, LID_T + z0, THRU))
            lid = lid.cut(cyl(hx, hy, z0 + LID_T - CBORE_H, CBORE_H + 0.1, CBORE_D))
        self.button_caps = []
        # ---- device features
        if self.dev.get('digits'):
            lid = self.cut_digit_windows(lid)
        if self.dev.get('tof'):
            lid = self.cut_tof_window(lid)
        if self.speaker:
            lid = self.add_speaker(lid)
        if self.dev.get('tower'):
            lid = self.add_tower_base(lid)
        lid = self.cut_buttons(lid)
        if not self.dev.get('tower'):
            lid = text_cut(lid, self.dev['title'] + '  ·  DETBMX', 5.0, (0, -self.ed / 2 + 8.0, self.lid_top), (1, 0, 0), (0, 0, 1), 0.6)
        return lid

    def window(self, lid, x1, y1, x2, y2, r=1.5):
        w = rrect(x2 - x1, y2 - y1, self.tray_h - 1, LID_T + 2, r).translate(((x1 + x2) / 2, (y1 + y2) / 2, 0))
        return lid.cut(w)

    def cut_digit_windows(self, lid):
        b = self.board
        self.windows = []
        mods = b.find('Module_7seg_digit_1x10')
        if mods:                                      # modular: a window over the lit part of each digit module
            for p in mods:
                pts = [p.local(lx, ly) for lx, ly in ((-13.5, -45.5), (13.5, -2.5))]
                x1, x2 = sorted((pts[0][0], pts[1][0])); y1, y2 = sorted((pts[0][1], pts[1][1]))
                self.windows.append((x1, y1, x2, y2))
        else:                                         # raw: the LEDs of each digit, boxes from design_raw.py (left edge 10, 45, 86, 121 from the board's edge)
            X0 = [10.0, 45.0, 86.0, 121.0]
            leds = [p for p in b.parts if p.name.startswith('LED_1206') and p.layer == 'F.Cu']
            used = set()
            for x0 in X0:
                xa, xb = -b.w / 2 + x0 - 1.0, -b.w / 2 + x0 + 27.5
                inside = [p for p in leds if xa <= p.x <= xb]
                used.update(id(p) for p in inside)
                x1 = min(p.bbox[0] for p in inside); x2 = max(p.bbox[2] for p in inside)
                y1 = min(p.bbox[1] for p in inside); y2 = max(p.bbox[3] for p in inside)
                self.windows.append((x1 - 2.5, y1 - 2.5, x2 + 2.5, y2 + 2.5))
            rest = [p for p in leds if id(p) not in used]
            groups = []
            for p in sorted(rest, key=lambda q: (q.x, q.y)):
                for g in groups:
                    if any(math.hypot(p.x - q.x, p.y - q.y) < 4.0 for q in g):
                        g.append(p); break
                else:
                    groups.append([p])
            for g in groups:
                self.windows.append((min(p.bbox[0] for p in g) - 2.0, min(p.bbox[1] for p in g) - 2.0,
                                     max(p.bbox[2] for p in g) + 2.0, max(p.bbox[3] for p in g) + 2.0))
        for w in self.windows:
            lid = self.window(lid, *w)
        return lid

    def cut_tof_window(self, lid):
        b = self.board
        mod = b.find('Module_VL53L0X')
        if mod:
            x, y = mod[0].local(2.6, -1.8)               # the sensor chip on the breakout, see hardware/tools/modfp.py
        else:
            chip = b.find('ST_VL53L0X')[0]
            x, y = chip.x, chip.y
        self.tof = (x, y)
        return lid.cut(cyl(x, y, self.tray_h - 1, LID_T + 2, 9.0))

    def add_speaker(self, lid):
        s = self.speaker
        x, y = s['x'], s['y']
        ring_h = SPEAKER_T + 1.0
        ring = cyl(x, y, self.tray_h - ring_h, ring_h + 0.05, SPEAKER_D + 0.6 + 2 * 1.6).cut(cyl(x, y, self.tray_h - ring_h - 1, ring_h + 2, SPEAKER_D + 0.6))
        lid = lid.union(ring)
        # a hexagonal field of small holes: the grille
        pitch, hole = 4.4, 2.6
        r_max = SPEAKER_D / 2 - 5.0
        n = int(r_max / pitch) + 1
        for j in range(-n, n + 1):
            for i in range(-n - 1, n + 2):
                gx = (i + 0.5 * (j % 2)) * pitch
                gy = j * pitch * math.sqrt(3) / 2
                if math.hypot(gx, gy) <= r_max:
                    lid = lid.cut(cyl(x + gx, y + gy, self.tray_h - 1, LID_T + 2, hole))
        return lid

    def cut_buttons(self, lid):
        """A hole above the MODE button (a printed cap goes in it) and a pin hole above RESET and BOOT."""
        self.pinholes = []
        for p in self.board.parts:
            if p.layer != 'F.Cu' or not p.name.startswith('SW_'):
                continue
            if p.value == 'MODE':
                self.mode_button = (p.x, p.y)
                lid = lid.cut(cyl(p.x, p.y, self.tray_h - 1, LID_T + 2, 6.4))
                lid = text_cut(lid, 'MODE', 2.6, (p.x, p.y + 6.6, self.lid_top), (1, 0, 0), (0, 0, 1), 0.4)
            elif p.value in ('RESET', 'BOOT'):
                lid = lid.cut(cyl(p.x, p.y, self.tray_h - 1, LID_T + 2, 2.8))
                lid = text_cut(lid, p.value, 2.4, (p.x, p.y + 4.2, self.lid_top), (1, 0, 0), (0, 0, 1), 0.4)
                self.pinholes.append((p.value, p.x, p.y))
        return lid

    def button_cap(self):
        if not hasattr(self, 'mode_button'):
            return None
        # flange under the lid, a stem through it that stands 1.5 mm proud, a plunger down to 0.5 mm above the switch
        sw_top = self.pcb_top + 2.6
        plunger = self.tray_h - 1.2 - sw_top - 0.5
        c = cyl(0, 0, 0, plunger, 4.0)
        c = c.union(cyl(0, 0, plunger, 1.2, 9.0))
        c = c.union(cyl(0, 0, plunger + 1.2, LID_T + 1.5, 5.8))
        return c, plunger

    # ---- the light indicator: the tower of four rings sits on the lid
    def tower_pillar_xy(self, k):
        r = (self.ring_d + 12) / 2 - 3.1
        a = math.radians(120 * k)
        return r * math.cos(a), r * math.sin(a)

    def add_tower_base(self, lid):
        r = (self.ring_d + 12) / 2 - 3.1
        for k in range(3):
            x, y = self.tower_pillar_xy(k)
            lid = lid.cut(hexnut(x, y, self.lid_top - 2.6, 2.7, 5.6))
        a = math.radians(60)
        rc = (self.ring_d / 2 + (self.ring_d + 12) / 2) / 2
        lid = lid.cut(cyl(rc * math.cos(a), rc * math.sin(a), self.tray_h - 1, LID_T + 2, 8.0))
        self.tower_rods = round(2.0 + 4 * TIER_H + 6.0 - 0.6)
        return lid

    def tier(self):
        bore = self.ring_d + 12
        od = self.tier_od
        t = cyl(0, 0, 0, TIER_H, od).cut(cyl(0, 0, 2.0, TIER_H, bore))
        for k in range(3):
            x, y = self.tower_pillar_xy(k)
            t = t.union(cyl(x, y, 0, TIER_H, 6.6))
        # three lugs under the edge of the ring board, between the pillars
        for k in range(3):
            a = math.radians(30 + 120 * k)
            rin, rout = self.ring_d / 2 - 3.5, bore / 2
            lug = box(rin, -4.0, 2.0 - 0.05, rout + 0.2, 4.0, 2.0 + 4.0).rotate((0, 0, 0), (0, 0, 1), math.degrees(a))
            t = t.union(lug)
        for k in range(3):
            x, y = self.tower_pillar_xy(k)
            t = t.cut(cyl(x, y, -1, TIER_H + 2, THRU))
        rc = (self.ring_d / 2 + bore / 2) / 2
        for k in range(3):
            a = math.radians(60 + 120 * k)
            t = t.cut(cyl(rc * math.cos(a), rc * math.sin(a), -1, 5.0, 5.0))
        return t

    def cap(self):
        od = self.tier_od
        c = cyl(0, 0, 0, 6.0, od)
        for k in range(3):
            x, y = self.tower_pillar_xy(k)
            c = c.cut(cyl(x, y, -1, 8, THRU)).cut(hexnut(x, y, 6.0 - 3.0, 3.1, 5.6))
        return c


# ---------------------------------------------------------------- output
def export(solid, path_base):
    cq.exporters.export(solid, path_base + '.stl', tolerance=0.05, angularTolerance=0.25)
    cq.exporters.export(solid, path_base + '.step')


def flip(solid, height):
    """Upside down on the print bed: turn 180 degrees about X, then lift so the lowest point is z = 0."""
    return solid.rotate((0, 0, 0), (1, 0, 0), 180).translate((0, 0, height))


def build(variant, device, outdir):
    c = Case(variant, device)
    os.makedirs(outdir, exist_ok=True)
    base = os.path.join(outdir, device)
    parts = []
    tray = c.tray()
    lid = c.lid()
    tray_zmin = -4.4 if c.dev.get('tripod') else 0.0
    for nm, sol in (('tray', tray), ('lid', lid)):
        if not sol.val().isValid():
            raise RuntimeError(f'{variant} {device}: the {nm} is not a valid solid')
    export(tray.translate((0, 0, -tray_zmin)), base + '-tray')
    parts.append(dict(name='tray', file=f'{device}-tray.stl', qty=1, pos=[0, 0, tray_zmin], rotx=0,
                      size=[round(c.ew, 1), round(c.ed, 1), round(c.tray_h - tray_zmin, 1)]))
    lid_top = c.lid_top
    export(flip(lid, lid_top), base + '-lid')
    parts.append(dict(name='lid', file=f'{device}-lid.stl', qty=1, pos=[0, 0, lid_top], rotx=180,
                      size=[round(c.ew, 1), round(c.ed, 1), round(lid_top - (c.pcb_top + 0.3), 1)]))
    bom = [dict(k='screw', n=4, len=screw_length(c)), dict(k='tap')]
    if hasattr(c, 'mode_button'):
        cap, plunger = c.button_cap()
        cap_h = plunger + 1.2 + LID_T + 1.5
        export(flip(cap, cap_h), base + '-button')
        parts.append(dict(name='button', file=f'{device}-button.stl', qty=1, pos=[c.mode_button[0], c.mode_button[1], c.tray_h - plunger - 1.2 + cap_h],
                          rotx=180, size=[9.0, 9.0, round(cap_h, 1)]))
    if c.dev.get('tower'):
        tier = c.tier()
        export(tier, base + '-tier')
        z0 = c.lid_top
        for k in range(4):
            parts.append(dict(name='tier', file=f'{device}-tier.stl', qty=4 if k == 0 else 0, pos=[0, 0, z0 + k * TIER_H], rotx=0,
                              size=[round(c.tier_od, 1), round(c.tier_od, 1), TIER_H]))
        cap = c.cap()
        export(cap, base + '-cap')
        parts.append(dict(name='cap', file=f'{device}-cap.stl', qty=1, pos=[0, 0, z0 + 4 * TIER_H], rotx=0,
                          size=[round(c.tier_od, 1), round(c.tier_od, 1), 6.0]))
        bom += [dict(k='rods', n=3, len=c.tower_rods, nuts=6), dict(k='ring', n=4, d=c.ring_d, variant=variant)]
    if c.dev.get('tripod'):
        bom.append(dict(k='tripod'))
    if c.speaker:
        bom.append(dict(k='speaker', d=SPEAKER_D, t=SPEAKER_T))
    # envelopes for the website view and the fit check
    env = []
    for p in c.board.parts:
        if p.layer == 'F.Cu' and p.height >= 2.4:
            env.append([round(v, 2) for v in p.bbox] + [round(c.pcb_top, 2), round(c.pcb_top + p.height, 2), p.value or p.name])
    if SKIPPED_TEXT:
        c.notes.append(dict(k='text', labels=sorted(set(SKIPPED_TEXT))))
        del SKIPPED_TEXT[:]
    info = dict(
        device=device, variant=variant, title=c.dev['title'],
        size=[round(c.ew, 1), round(c.ed, 1), round(c.lid_top - tray_zmin, 1)],
        board=dict(w=round(c.board.w, 1), d=round(c.board.d, 1), z=[round(FLOOR + STAND, 2), round(c.pcb_top, 2)]),
        parts=parts, envelopes=env, bom=bom, notes=c.notes,
        openings=[o.as_json() for o in c.openings],
        inner_height=c.inner_h, screw=screw_length(c))
    if getattr(c, 'pinholes', None):
        info['pinholes'] = [v for v, _, _ in c.pinholes]
    if c.speaker:
        info['speaker'] = dict(x=round(c.speaker['x'], 1), y=round(c.speaker['y'], 1), d=SPEAKER_D, under=c.speaker['under'])
    if hasattr(c, 'windows'):
        info['windows'] = [[round(v, 1) for v in w] for w in c.windows]
    json.dump(info, open(os.path.join(outdir, 'case.json'), 'w'), indent=1)
    return c, info


def screw_length(c):
    seat = c.tray_h + LID_T - CBORE_H
    need = seat - (FLOOR + STAND - 7.0)
    return next(s for s in SCREWS if s >= need)


def main(argv):
    args = argv[1:]
    variants = [a for a in args if a in ('modular', 'raw')]
    devices = [a for a in args if a in DEVICES]
    if len(variants) + len(devices) != len(args):
        sys.exit('usage: build.py [modular|raw] [gate_controller|light_indicator|display_unit|checkpoint]')
    for variant in ('modular', 'raw'):
        for device in DEVICES:
            if (variants and variant not in variants) or (devices and device not in devices):
                continue
            out = os.path.join(HERE, variant, device)
            c, info = build(variant, device, out)
            print(f'{variant:8} {device:16} {info["size"]}  inner height {info["inner_height"]}  screw M3x{info["screw"]}'
                  + (f'  notes: {len(info["notes"])}' if info['notes'] else ''), flush=True)


if __name__ == '__main__':
    main(sys.argv)
