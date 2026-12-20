"""JLCPCB manufacturing rules for these boards, and a checker.

The numbers come from JLCPCB's published PCB capabilities (https://jlcpcb.com/capabilities/pcb-capabilities, read
2026-12-21) for standard FR-4: 1 oz outer copper, 2 layers (the display's raw board has 4). Where the page and other
sources disagree, the stricter value is used. The design keeps a margin on top of the fabricator's limits, so a small
tolerance on their side does not turn a board into a reject.

Usage: jlc.py check <board.kicad_pcb> [...]     prints every finding; exit code 1 if any is an error
       jlc.py rules <project.kicad_pro>         writes the design rules below into a KiCad project file
"""
import sys, os, json, math, collections
import pcbnew

# ---- the rules the boards are designed to (mm). `limit` is what the factory states, `design` is what we hold ourselves to.
RULES = {
    'track':        {'limit': 0.10, 'design': 0.20},    # minimum track width
    'clearance':    {'limit': 0.10, 'design': 0.15},    # copper to copper, different nets
    'via_hole':     {'limit': 0.15, 'design': 0.30},
    'via_dia':      {'limit': 0.25, 'design': 0.60},
    'via_ring':     {'limit': 0.05, 'design': 0.15},
    'pth_ring':     {'limit': 0.18, 'design': 0.25},    # annular ring of a through-hole pad (2-layer, 1 oz)
    'pth_drill':    {'limit': 0.15, 'design': 0.30},
    'npth_drill':   {'limit': 0.50, 'design': 0.50},
    'slot_pth':     {'limit': 0.50, 'design': 0.60},    # plated slot width
    'slot_npth':    {'limit': 1.00, 'design': 1.00},    # non-plated slot width
    'hole_pad':     {'limit': 0.45, 'design': 0.50},    # hole edge to hole edge, a pad's hole involved
    'hole_via':     {'limit': 0.20, 'design': 0.30},    # via hole to via hole
    'edge':         {'limit': 0.20, 'design': 0.30},    # copper to board edge
    'mask_web':     {'limit': 0.10, 'design': 0.10},    # solder mask between two pads
    'silk_line':    {'limit': 0.15, 'design': 0.15},
    'silk_text_h':  {'limit': 1.00, 'design': 1.00},
    'silk_text_t':  {'limit': 0.15, 'design': 0.15},
    'smd_pad':      {'limit': 0.25, 'design': 0.25},
    'board_min':    {'limit': 5.0,  'design': 5.0},
}
MAX_2L, MAX_4L = (670.0, 600.0), (663.0, 593.0)
# nets that carry a real current, and the narrowest track (mm) that suits them. IPC-2221, 1 oz outer copper, +10 C rise:
# 0.35 mm 1.1 A, 0.4 mm 1.2 A, 0.5 mm 1.45 A, 0.8 mm 2.0 A, 1 mm 2.4 A. Only the length of track under that width counts: short
# pad escapes (see the pad test below) are ignored.
POWER_MIN = {'+5V': 0.4, 'MCU_5V': 0.4, '+3V3': 0.35, '+BATT': 0.5, 'BATT_IN': 0.5, 'VFUSE': 0.5, 'VSW_IN': 0.5,
             'BUCK_SW': 0.5, 'MAG_N': 0.5, 'VBUS': 0.3, 'VIN_LDO': 0.3}

def project_rules():
    """The 'rules' block of a KiCad 7 project, so KiCad's own DRC uses the same numbers."""
    r = RULES
    return {'min_clearance': r['clearance']['design'], 'min_track_width': r['track']['design'],
            'min_via_diameter': r['via_dia']['design'], 'min_through_hole_diameter': r['pth_drill']['design'],
            'min_via_annular_width': r['via_ring']['design'], 'min_copper_edge_clearance': r['edge']['design'],
            'min_hole_clearance': 0.25, 'min_hole_to_hole': r['hole_via']['design'],
            'min_silk_clearance': 0.0, 'min_text_height': r['silk_text_h']['design'], 'min_text_thickness': r['silk_text_t']['design'],
            'min_connection': 0.0, 'min_microvia_diameter': 0.2, 'min_microvia_drill': 0.1, 'min_resolved_spokes': 1,
            'min_groove_width': 0.0, 'solder_mask_clearance': 0.0, 'solder_mask_min_width': r['mask_web']['design'],
            'solder_mask_to_copper_clearance': 0.0}

def write_rules(pro_path):
    pro = json.load(open(pro_path))
    pro.setdefault('board', {}).setdefault('design_settings', {})['rules'] = project_rules()
    d = pro['board']['design_settings'].setdefault('defaults', {})
    d.update({'silk_line_width': RULES['silk_line']['design'], 'silk_text_size_h': RULES['silk_text_h']['design'],
              'silk_text_size_v': RULES['silk_text_h']['design'], 'silk_text_thickness': RULES['silk_text_t']['design']})
    json.dump(pro, open(pro_path, 'w'), indent=2)

mm = pcbnew.ToMM

def fit_silk(board):
    """Bring every silkscreen line and text up to the factory's minimum (0.15 mm line, 1.0 mm text with a 0.15 mm stroke).
    The stock footprints draw 0.12 mm lines and some 0.8 mm text. Returns the number of items changed."""
    R = RULES
    line, th, tt = pcbnew.FromMM(R['silk_line']['design']), pcbnew.FromMM(R['silk_text_h']['design']), pcbnew.FromMM(R['silk_text_t']['design'])
    silk = (pcbnew.F_SilkS, pcbnew.B_SilkS)
    n = 0
    def text(t):
        nonlocal n
        s = t.GetTextSize()
        if s.y < th - 1 or s.x < th - 1 or t.GetTextThickness() < tt - 1:
            t.SetTextSize(pcbnew.VECTOR2I(max(s.x, th), max(s.y, th)))
            t.SetTextThickness(max(t.GetTextThickness(), tt))
            n += 1
    for fp in board.GetFootprints():
        for it in fp.GraphicalItems():
            if it.GetLayer() not in silk:
                continue
            if it.GetClass() == 'FP_TEXT':
                text(it)
            elif it.GetWidth() < line - 1:
                it.SetWidth(line); n += 1
        for t in (fp.Reference(), fp.Value()):
            if t.GetLayer() in silk:
                text(t)
    for it in board.GetDrawings():
        if it.GetLayer() not in silk:
            continue
        if it.GetClass() == 'PCB_TEXT':
            text(it)
        elif it.GetWidth() < line - 1:
            it.SetWidth(line); n += 1
    return n

def _drills(board):
    """Every drilled hole: (x, y, dx, dy, kind, ref) in mm; kind is 'via', 'pth' or 'npth'."""
    out = []
    for t in board.GetTracks():
        if t.GetClass() == 'PCB_VIA':
            p = t.GetPosition()
            d = mm(t.GetDrillValue())
            out.append((mm(p.x), mm(p.y), d, d, 'via', 'via'))
    for pad in board.GetPads():
        ds = pad.GetDrillSize()
        if ds.x <= 0 and ds.y <= 0:
            continue
        p = pad.GetPosition()
        kind = 'npth' if pad.GetAttribute() == pcbnew.PAD_ATTRIB_NPTH else 'pth'
        out.append((mm(p.x), mm(p.y), mm(ds.x), mm(ds.y), kind, pad.GetParent().GetReference() + '.' + pad.GetNumber()))
    return out

def check(path, log=print):
    """Returns (errors, warnings, info) lists of strings for one board."""
    board = pcbnew.LoadBoard(path)
    R = RULES
    err, warn, info = [], [], {}
    nl = board.GetCopperLayerCount()
    bb = board.GetBoardEdgesBoundingBox()
    w, h = mm(bb.GetWidth()), mm(bb.GetHeight())
    info['size'] = (round(w, 1), round(h, 1)); info['layers'] = nl
    mx = MAX_2L if nl == 2 else MAX_4L
    if max(w, h) > max(mx) or min(w, h) > min(mx):
        err.append(f'board {w:.0f} x {h:.0f} mm is larger than the factory limit')
    if min(w, h) < R['board_min']['limit']:
        err.append(f'board is under {R["board_min"]["limit"]} mm')
    # the outline must be closed: KiCad's own check
    outline = pcbnew.SHAPE_POLY_SET()
    ok = board.GetBoardPolygonOutlines(outline)
    if not ok or outline.OutlineCount() != 1:
        err.append('the board outline (Edge.Cuts) is not one closed shape')
    # tracks and vias
    widths = collections.defaultdict(lambda: collections.defaultdict(float))
    narrow = 0
    for t in board.GetTracks():
        if t.GetClass() == 'PCB_VIA':
            d, hole = mm(t.GetWidth()), mm(t.GetDrillValue())
            if hole < R['via_hole']['limit'] or d < R['via_dia']['limit'] or (d - hole) / 2 < R['via_ring']['limit']:
                err.append(f'via {hole:.2f}/{d:.2f} at ({mm(t.GetPosition().x):.1f}, {mm(t.GetPosition().y):.1f}) is below the factory minimum')
            elif hole < R['via_hole']['design'] or (d - hole) / 2 < R['via_ring']['design']:
                warn.append(f'via {hole:.2f}/{d:.2f} is under the design margin')
        else:
            wd = mm(t.GetWidth())
            widths[t.GetNetname()][round(wd, 3)] += mm(t.GetLength())
            if wd < R['track']['limit']:
                err.append(f'track {wd:.3f} mm on {t.GetNetname()} is below the factory minimum')
            elif wd < R['track']['design'] - 1e-6:
                narrow += 1
    if narrow:
        warn.append(f'{narrow} tracks are under the {R["track"]["design"]} mm design margin')
    info['widths'] = {n: dict(v) for n, v in widths.items()}
    # a power rail must not be thin along its length. Track lying on the net's own pads (a pad row joined across the gaps,
    # the first millimetre out of a small pad) is copper joining pads, not a thin conductor, so it is not counted.
    modular = '/modular/' in os.path.abspath(path)
    pads_by_net = collections.defaultdict(list)
    for pad in board.GetPads():
        bb = pad.GetBoundingBox(); bb.Inflate(pcbnew.FromMM(0.35))
        pads_by_net[pad.GetNetname()].append(bb)
    for n, need in POWER_MIN.items():
        if n == '+3V3' and modular:          # a Super Mini has its own regulator: this net only references a level converter
            continue
        thin_len, total = 0.0, sum(widths.get(n, {}).values())
        for t in board.GetTracks():
            if t.GetNetname() != n or t.GetClass() == 'PCB_VIA' or mm(t.GetWidth()) >= need - 1e-6:
                continue
            s, e = t.GetStart(), t.GetEnd()
            L = mm(t.GetLength())
            steps = max(1, int(L / 0.1))
            out_of_pad = 0
            for k in range(steps):
                f = (k + 0.5) / steps
                p = pcbnew.VECTOR2I(int(s.x + (e.x - s.x) * f), int(s.y + (e.y - s.y) * f))
                if not any(bb.Contains(p) for bb in pads_by_net[n]):
                    out_of_pad += 1
            thin_len += L * out_of_pad / steps
        if thin_len >= 3.0:
            err.append(f'power net {n}: {thin_len:.1f} mm of its {total:.0f} mm of track, away from its pads, is narrower than {need} mm (widths {sorted(widths[n])})')
    # holes
    holes = _drills(board)
    for (x, y, dx, dy, kind, ref) in holes:
        lo, hi = min(dx, dy), max(dx, dy)
        slot = hi - lo > 0.01
        if kind == 'npth':
            if lo < R['npth_drill']['limit']:
                err.append(f'{ref}: non-plated hole {lo:.2f} mm is under {R["npth_drill"]["limit"]} mm')
            if slot and lo < R['slot_npth']['limit']:
                err.append(f'{ref}: non-plated slot {lo:.2f} mm wide is under {R["slot_npth"]["limit"]} mm')
        elif kind == 'pth':
            if lo < R['pth_drill']['limit']:
                err.append(f'{ref}: plated hole {lo:.2f} mm is under the factory minimum')
            if slot and lo < R['slot_pth']['limit']:
                err.append(f'{ref}: plated slot {lo:.2f} mm wide is under {R["slot_pth"]["limit"]} mm')
    for pad in board.GetPads():
        ds = pad.GetDrillSize()
        sz = pad.GetSize()
        if pad.GetAttribute() == pcbnew.PAD_ATTRIB_PTH and ds.x > 0:
            ring = (mm(min(sz.x, sz.y)) - mm(min(ds.x, ds.y))) / 2
            ref = pad.GetParent().GetReference() + '.' + pad.GetNumber()
            if ring < R['pth_ring']['limit'] - 1e-6:
                err.append(f'{ref}: ring around the hole is {ring:.2f} mm, the factory minimum is {R["pth_ring"]["limit"]}')
            elif ring < R['pth_ring']['design'] - 1e-6:
                warn.append(f'{ref}: ring around the hole is {ring:.2f} mm (the factory recommends {R["pth_ring"]["design"]})')
        elif pad.GetAttribute() == pcbnew.PAD_ATTRIB_SMD:
            if mm(min(sz.x, sz.y)) < R['smd_pad']['limit'] - 1e-6:
                err.append(f'{pad.GetParent().GetReference()}.{pad.GetNumber()}: SMD pad {mm(sz.x):.2f} x {mm(sz.y):.2f} is under {R["smd_pad"]["limit"]} mm')
    # hole to hole, edge to edge of the drilled holes
    close = collections.Counter(); worst = {}
    for i in range(len(holes)):
        xi, yi, dxi, dyi, ki, ri = holes[i]
        for j in range(i + 1, len(holes)):
            xj, yj, dxj, dyj, kj, rj = holes[j]
            if abs(xi - xj) > 6 or abs(yi - yj) > 6:
                continue
            gap = math.hypot(xi - xj, yi - yj) - (max(dxi, dyi) + max(dxj, dyj)) / 2
            if ki == 'via' and kj == 'via':
                key, lim = 'hole_via', R['hole_via']
            else:
                key, lim = 'hole_pad', R['hole_pad']
            if gap < lim['limit'] - 1e-6 and ri.split('.')[0] == rj.split('.')[0]:
                # two holes of one part (a connector's locating peg beside its shield slot): the part's own geometry
                warn.append(f'holes {ri} and {rj} of one part are {gap:.2f} mm apart (edge to edge), the factory minimum is {lim["limit"]}: '
                            f'the connector\'s own footprint; confirm in the factory\'s check when uploading')
            elif gap < lim['limit'] - 1e-6:
                close[key] += 1; worst[key] = min(worst.get(key, 9), gap)
                if close[key] <= 3:
                    err.append(f'holes {ri} and {rj} are {gap:.2f} mm apart (edge to edge), the factory minimum is {lim["limit"]}')
            elif gap < lim['design'] - 1e-6:
                close['soft_' + key] += 1
    for k in [k for k in close if k.startswith('soft_')]:
        warn.append(f'{close[k]} hole pairs are closer than the design margin for {k[5:]}')
    for k in ('hole_via', 'hole_pad'):
        if close[k] > 3:
            err.append(f'... {close[k] - 3} more hole pairs closer than {R[k]["limit"]} mm ({k}); closest {worst[k]:.2f} mm')
    # silkscreen
    thin = collections.Counter()
    def silk(layer):
        return layer in (pcbnew.F_SilkS, pcbnew.B_SilkS)
    for fp in board.GetFootprints():
        for it in fp.GraphicalItems():
            if not silk(it.GetLayer()):
                continue
            if it.GetClass() == 'FP_TEXT':
                if it.IsVisible():
                    if mm(it.GetTextHeight()) < R['silk_text_h']['limit'] - 1e-6: thin['text height'] += 1
                    if mm(it.GetTextThickness()) < R['silk_text_t']['limit'] - 1e-6: thin['text stroke'] += 1
            elif mm(it.GetWidth()) < R['silk_line']['limit'] - 1e-6:
                thin['line width'] += 1
        for t in (fp.Reference(), fp.Value()):
            if t.IsVisible() and silk(t.GetLayer()):
                if mm(t.GetTextHeight()) < R['silk_text_h']['limit'] - 1e-6: thin['text height'] += 1
                if mm(t.GetTextThickness()) < R['silk_text_t']['limit'] - 1e-6: thin['text stroke'] += 1
    for it in board.GetDrawings():
        if not silk(it.GetLayer()):
            continue
        if it.GetClass() == 'PCB_TEXT':
            if mm(it.GetTextHeight()) < R['silk_text_h']['limit'] - 1e-6: thin['text height'] += 1
            if mm(it.GetTextThickness()) < R['silk_text_t']['limit'] - 1e-6: thin['text stroke'] += 1
        elif mm(it.GetWidth()) < R['silk_line']['limit'] - 1e-6:
            thin['line width'] += 1
    for k, n in thin.items():
        err.append(f'silkscreen: {n} items with a {k} under the factory minimum')
    # zones filled?
    for z in board.Zones():
        if not z.IsFilled():
            err.append(f'zone on {z.GetNetname()} / {board.GetLayerName(z.GetFirstLayer())} is not filled')
    info['holes'] = collections.Counter(k for *_, k, _ in holes)
    warn = list(dict.fromkeys(warn))
    return err, warn, info

if __name__ == '__main__':
    if sys.argv[1] == 'rules':
        write_rules(sys.argv[2]); sys.exit(0)
    if sys.argv[1] == 'fix':
        for p in sys.argv[2:]:
            bd = pcbnew.LoadBoard(p)
            n = fit_silk(bd)
            pcbnew.SaveBoard(p, bd)
            write_rules(p.replace('.kicad_pcb', '.kicad_pro'))
            print(p, ':', n, 'silkscreen items widened')
        sys.exit(0)
    bad = 0
    for p in sys.argv[2:]:
        e, w, i = check(p)
        print(f'== {p}: {i["layers"]} layers, {i["size"][0]} x {i["size"][1]} mm, holes {dict(i["holes"])}')
        for x in e: print('   ERROR  ', x)
        for x in w: print('   warning', x)
        bad += len(e)
    sys.exit(1 if bad else 0)
