"""Schematic writer: every pin gets a short wire and a net label or power symbol; parts sit in framed groups."""
import json, os
import hwlib
from hwlib import F, Str, dump, parse, find, prop, uid
from model import POWER_NETS

STUB = 2.54
CH = 1.3            # width of one character at 1.27 mm text
GRID = 1.27

def g(v):
    return round(v / GRID) * GRID

def outward(angle):
    """Unit vector (symbol coordinates, y up) pointing away from the body for a pin angle."""
    return {0: (-1, 0), 90: (0, -1), 180: (1, 0), 270: (0, 1)}[angle % 360]

class Placed:
    pass

def _rot(px, py, rot):
    if rot == 90: return -py, px
    if rot == 180: return -px, -py
    if rot == 270: return py, -px
    return px, py

class Sheet:
    def __init__(self, board, project):
        self.b, self.project = board, project
        self.sheet_uuid = uid(f'{board.variant}/{board.name}/sheet')
        self.items, self.wires, self.defs = [], [], {}
        self.pwr_n = 0

    # ---- low level
    def symdef(self, lib_id):
        if lib_id not in self.defs:
            t = hwlib.symbol_tree(lib_id)
            t = parse(dump(t))
            t[1] = Str(lib_id)
            self.defs[lib_id] = t
        return self.defs[lib_id]

    def wire(self, a, b):
        self.wires.append(((round(a[0], 4), round(a[1], 4)), (round(b[0], 4), round(b[1], 4))))

    def label(self, name, p, out):
        # out: outward vector in screen coords
        just = 'left' if out[0] >= 0 else 'right'
        ang = 0 if out[0] >= 0 else 180
        self.items.append(f'(label "{name}" (at {F(p[0])} {F(p[1])} {ang}) (fields_autoplaced) '
                          f'(effects (font (size 1.27 1.27)) (justify {just} bottom)) (uuid {uid(f"{self.project}/lbl/{name}/{len(self.items)}")}))')

    def nc(self, p):
        self.items.append(f'(no_connect (at {F(p[0])} {F(p[1])}) (uuid {uid(f"{self.project}/nc/{len(self.items)}")}))')

    def text(self, s, x, y, size=1.27, bold=False):
        s = s.replace('\\', '\\\\').replace('"', '\\"').replace('\n', '\\n')
        self.items.append(f'(text "{s}" (at {F(x)} {F(y)} 0) (effects (font (size {size} {size}){" bold" if bold else ""}) (justify left top)) '
                          f'(uuid {uid(f"{self.project}/txt/{len(self.items)}")}))')

    def frame(self, x1, y1, x2, y2, title):
        pts = ' '.join(f'(xy {F(a)} {F(b)})' for a, b in [(x1, y1), (x2, y1), (x2, y2), (x1, y2), (x1, y1)])
        self.items.append(f'(polyline (pts {pts}) (stroke (width 0.15) (type dash)) (uuid {uid(f"{self.project}/frm/{len(self.items)}")}))')
        self.text(title, x1 + 2, y1 + 1.5, 1.8, True)

    def instance(self, lib_id, x, y, rot, ref, value, fp, fields, puid, hide_ref=False, unit=1, pinnums=()):
        """fields: ((rx, ry, justify), (vx, vy, justify))"""
        self.symdef(lib_id)
        (rx, ry, rj), (vx, vy, vj) = fields
        ang = 90 if rot in (90, 270) and False else 0
        def prop_(k, v, px, py, just='', hide=False):
            j = f' (justify {just})' if just else ''
            h = ' hide' if hide else ''
            return f'(property "{k}" "{v}" (at {F(px)} {F(py)} {ang}) (effects (font (size 1.27 1.27)){j}{h}))'
        out = [f'(symbol (lib_id "{lib_id}") (at {F(x)} {F(y)} {rot}) (unit {unit}) (in_bom yes) (on_board yes) (dnp no) (uuid {puid})',
               prop_('Reference', ref, rx, ry, rj, hide_ref), prop_('Value', value, vx, vy, vj),
               prop_('Footprint', fp, x, y, hide=True), prop_('Datasheet', '~', x, y, hide=True)]
        out += [f'(pin "{n}" (uuid {uid(f"{puid}/pin/{n}")}))' for n in pinnums]
        out.append(f'(instances (project "{self.project}" (path "/{self.sheet_uuid}" (reference "{ref}") (unit {unit}))))')
        out[-1] += ')'
        self.items.append('\n'.join(out))

    def power_symbol(self, net, p, out):
        """Power symbol whose graphics extend along `out` (screen vector)."""
        self.pwr_n += 1
        lib_id = f'power:{net}'
        base = (0, -1) if net == 'GND' else (0, 1)      # symbol-space direction of the drawing
        want = (out[0], -out[1])                         # to symbol space (y up)
        rot = next(r for r in (0, 90, 180, 270) if _rot(base[0], base[1], r) == want)
        tip = (p[0] + out[0] * 3.8, p[1] + out[1] * 3.8)
        just = '' if out[0] == 0 else ('left' if out[0] > 0 else 'right')
        vx = tip[0] + (0.6 if out[0] > 0 else -0.6 if out[0] < 0 else 0)
        vy = tip[1] + (0.0 if out[0] else 0.9 * out[1])
        self.instance(lib_id, p[0], p[1], rot, f'#PWR{self.pwr_n:03d}', net, '', ((p[0], p[1], ''), (vx, vy, just)),
                      uid(f'{self.project}/pwr/{self.pwr_n}'), hide_ref=True, pinnums=['1'])
        return

    # ---- parts
    def place(self, part, ox, oy):
        """Draw one part with its cell origin at (ox, oy) (top-left of the cell). Returns nothing."""
        cell = part._cell
        b = self.b
        cx, cy = ox - cell['xmin'], oy - cell['ymin']          # symbol origin
        pins = b.expanded_pins(part)
        tree = hwlib.symbol_tree(part.lib_id)
        sp = [p for p in hwlib.pins_of(tree) if p.unit in (0, 1)]
        seen = set()
        for p in sp:
            key = (p.x, p.y)
            px, py = cx + p.x, cy - p.y
            net = pins.get(p.number)
            if key in seen:
                continue
            leader = [q for q in sp if (q.x, q.y) == key]
            net = next((pins.get(q.number) for q in leader if pins.get(q.number)), None)
            seen.add(key)
            if net is None:
                self.nc((px, py)); continue
            ox_, oy_ = outward(p.angle)
            out = (ox_, -oy_)
            end = (px + out[0] * STUB, py + out[1] * STUB)
            self.wire((px, py), end)
            if net in POWER_NETS and out[0] == 0:
                self.power_symbol(net, end, out)
            else:
                self.label(net, end, out)
        f = cell['fields']
        fields = ((cx + f[0][0], cy + f[0][1], f[0][2]), (cx + f[1][0], cy + f[1][1], f[1][2]))
        self.instance(part.lib_id, cx, cy, 0, part.ref, part.value, part.fp, fields, part.uuid,
                      pinnums=sorted({p.number for p in sp}))

    def measure(self, part):
        """Compute the part's cell extents (relative to the symbol origin) and its field positions."""
        tree = hwlib.symbol_tree(part.lib_id)
        sp = [p for p in hwlib.pins_of(tree) if p.unit in (0, 1)]
        pins = self.b.expanded_pins(part)
        xs, ys = [0.0], [0.0]
        for p in sp:
            px, py = p.x, -p.y
            xs += [px]; ys += [py]
        xmin, xmax, ymin, ymax = min(xs), max(xs), min(ys), max(ys)
        bx1, bx2, by1, by2 = xmin, xmax, ymin, ymax
        for p in sp:
            net = next((pins.get(q.number) for q in sp if (q.x, q.y) == (p.x, p.y) and pins.get(q.number)), None)
            if net is None:
                continue
            ox_, oy_ = outward(p.angle)
            ex, ey = p.x + ox_ * STUB, -(p.y + oy_ * STUB)
            if net in POWER_NETS and ox_ == 0:
                ln = 4.0
                if ox_: xmin, xmax = min(xmin, ex + ox_ * ln), max(xmax, ex + ox_ * ln)
                else: ymin, ymax = min(ymin, ey - oy_ * ln), max(ymax, ey - oy_ * ln)
                xmin, xmax, ymin, ymax = min(xmin, ex), max(xmax, ex), min(ymin, ey), max(ymax, ey)
                if net != 'GND' or True:
                    ln2 = len(net) * CH + 1
                    xmax = max(xmax, ex + (ln2 if ox_ >= 0 else 0)); xmin = min(xmin, ex - (ln2 if ox_ < 0 else 0))
            else:
                ln = len(net) * CH + 1
                if ox_ < 0: xmin = min(xmin, ex - ln)
                else: xmax = max(xmax, ex + ln)
                if not ox_:
                    xmax = max(xmax, ex + ln)
                    ymin, ymax = min(ymin, ey - 1.5), max(ymax, ey + 1.5)
                ymin, ymax = min(ymin, ey), max(ymax, ey)
        w_body = bx2 - bx1
        narrow = (bx2 - bx1) < 4 and len(sp) <= 2
        ref_t, val_t = part.ref, str(part.value)
        if narrow:
            fx = max(xmax, 2.54) + 0.6 - 0.0
            fields = ((2.54, -1.27, 'left'), (2.54, 1.27, 'left'))
            xmax = max(xmax, 2.54 + max(len(ref_t), len(val_t)) * CH)
        else:
            top = by1 - 3.8 if True else 0
            fields = ((0, min(ymin, by1 - STUB) - 2.2, ''), (0, max(ymax, by2 + STUB) + 3.4, ''))
            # centre fields over the body, keep inside the cell
            ymin = min(ymin, fields[0][1] - 1.5)
            ymax = max(ymax, fields[1][1] + 1.5)
            fcx = (bx1 + bx2) / 2
            fields = ((fcx, fields[0][1], ''), (fcx, fields[1][1], ''))
            half = max(len(ref_t), len(val_t)) * CH / 2
            xmin, xmax = min(xmin, fcx - half), max(xmax, fcx + half)
        part._cell = dict(xmin=xmin - 1.5, xmax=xmax + 1.5, ymin=ymin - 1.5, ymax=ymax + 1.5, fields=fields)
        # snap the symbol origin to the grid: cell origin offsets are multiples of the grid
        part._cell['xmin'] = g(part._cell['xmin'] - 1.27)
        part._cell['ymin'] = g(part._cell['ymin'] - 1.27)

    # ---- whole sheet
    def build(self, notes=None):
        b = self.b
        # measure every part
        for p in b.parts.values():
            self.measure(p)
        gap = 5.08
        frames = []
        for gname, gnote in b.groups.items():
            plist = [p for p in b.parts.values() if p.group == gname]
            if not plist:
                continue
            target_w = b.extra.get('group_width', {}).get(gname, 120)
            x = y = 0.0
            row_h = 0.0
            max_x = 0.0
            placed = []
            for p in plist:
                c = p._cell
                w, h = c['xmax'] - c['xmin'], c['ymax'] - c['ymin']
                if x > 0 and x + w > target_w:
                    x = 0.0; y += row_h + gap; row_h = 0.0
                placed.append((p, x, y))
                x += w + gap
                row_h = max(row_h, h)
                max_x = max(max_x, x - gap)
            note_h = 0
            if gnote:
                note_h = 4.0 * (gnote.count('\n') + 1) + 3
            frames.append(dict(name=gname, note=gnote, items=placed, w=max_x + 6, h=y + row_h + 10 + note_h, note_h=note_h))
        # shelf-pack the frames on the smallest sheet that holds them
        sizes = [('A4', 297, 210), ('A3', 420, 297), ('A2', 594, 420), ('A1', 841, 594), ('A0', 1189, 841)]
        def pack(sheet_w):
            x = y = 12.0
            row_h = 0.0
            tot_w = 0.0
            for f in frames:
                if x > 12 and x + f['w'] > sheet_w:
                    x = 12.0; y += row_h + 8; row_h = 0.0
                f['x'], f['y'] = x, y
                x += f['w'] + 8
                row_h = max(row_h, f['h'])
                tot_w = max(tot_w, x - 8)
            return tot_w, y + row_h + 38
        chosen = 'A0'
        for name, pw, ph in sizes:
            tot_w, tot_h = pack(pw - 32)
            if tot_w + 14 <= pw and tot_h <= ph and max(f['w'] for f in frames) <= pw - 32:
                chosen = name
                break
        for f in frames:
            fx, fy = g(f['x']), g(f['y'])
            self.frame(fx, fy, fx + f['w'], fy + f['h'], f['name'])
            if f['note']:
                self.text(f['note'], fx + 3, fy + 6, 1.27)
            for (p, ix, iy) in f['items']:
                self.place(p, g(fx + 3 + ix), g(fy + 9 + f['note_h'] + iy))
        self.paper = chosen
        # PWR_FLAGs
        return frames

    def write(self, path):
        b = self.b
        # wires: cut where a pin/wire end lies inside another wire (all ours are stubs, so just junctions)
        defs = []
        for lib_id, body in self.defs.items():
            defs.append(dump(body))
        com = ''.join(f' (comment {i + 1} "{c}")' for i, c in enumerate(b.notes[:9]))
        out = ['(kicad_sch (version 20230121) (generator eeschema)', f'(uuid {self.sheet_uuid})', f'(paper "{self.paper}")',
               f'(title_block (title "{b.title}") (date "2026-12-15") (rev "B"){com})', '(lib_symbols', *defs, ')']
        out += [f'(wire (pts (xy {F(a[0])} {F(a[1])}) (xy {F(c[0])} {F(c[1])})) (stroke (width 0) (type default)) (uuid {uid(f"{self.project}/w/{i}")}))'
                for i, (a, c) in enumerate(self.wires)]
        out += self.items
        out.append('(sheet_instances (path "/" (page "1")))')
        out.append(')')
        open(path, 'w').write('\n'.join(out) + '\n')

def write_project(board, outdir):
    """Writes <outdir>/<name>.kicad_sch, .kicad_pro and the library tables. Returns the Sheet."""
    os.makedirs(outdir, exist_ok=True)
    s = Sheet(board, board.name)
    s.build()
    # PWR_FLAG on requested nets: drawn in the lower left corner
    fx, fy = 20.0, 12.0
    s.write(f'{outdir}/{board.name}.kicad_sch')
    json.dump({'meta': {'filename': f'{board.name}.kicad_pro', 'version': 1}, 'sheets': [[s.sheet_uuid, '']]},
              open(f'{outdir}/{board.name}.kicad_pro', 'w'), indent=2)
    open(f'{outdir}/sym-lib-table', 'w').write(
        '(sym_lib_table\n  (lib (name "detbmx")(type "KiCad")(uri "${KIPRJMOD}/../../lib/detbmx.kicad_sym")(options "")(descr "DetBMX parts"))\n)\n')
    open(f'{outdir}/fp-lib-table', 'w').write(
        '(fp_lib_table\n  (lib (name "detbmx")(type "KiCad")(uri "${KIPRJMOD}/../../lib/detbmx.pretty")(options "")(descr "DetBMX footprints"))\n)\n')
    return s
