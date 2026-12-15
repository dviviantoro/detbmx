"""Builds a .kicad_pcb from a Board model with the pcbnew API: footprints, placement, routing, pours."""
import os, json, math, time, shutil
import pcbnew
from pcbnew import FromMM, ToMM, VECTOR2I
import hwlib, place, router

OFF = (40.0, 40.0)           # board origin on the KiCad sheet (mm)
FP_DIRS = {}

def pt(x, y):
    return VECTOR2I(FromMM(x + OFF[0]), FromMM(y + OFF[1]))

def fp_path(lib):
    if lib == 'detbmx':
        return os.path.abspath(os.path.join(hwlib.LIBDIR, 'detbmx.pretty'))
    return f'{hwlib.KICAD_FP}/{lib}.pretty'

def load_fp(libid):
    lib, name = libid.split(':')
    fp = pcbnew.FootprintLoad(fp_path(lib), name)
    assert fp is not None, f'footprint {libid} not found'
    for m in fp.Models():
        fn = m.m_Filename
        for old in ('${KICAD6_3DMODEL_DIR}', '${KICAD8_3DMODEL_DIR}', '${KISYS3DMOD}'):
            fn = fn.replace(old, '${KICAD7_3DMODEL_DIR}')
        m.m_Filename = fn
    return fp

def mm(v):
    return v / 1e6

def local_geometry(libid):
    """Bounding box (courtyard if any) and pad centres of a footprint at origin, rotation 0, top side."""
    fp = load_fp(libid)
    bb = None
    cy = fp.GetCourtyard(pcbnew.F_CrtYd)
    if cy.OutlineCount() > 0:
        b = cy.BBox()
        bb = (mm(b.GetX()), mm(b.GetY()), mm(b.GetX() + b.GetWidth()), mm(b.GetY() + b.GetHeight()))
    else:
        b = fp.GetBoundingBox(False, False)
        bb = (mm(b.GetX()), mm(b.GetY()), mm(b.GetX() + b.GetWidth()), mm(b.GetY() + b.GetHeight()))
    pads = {}
    for p in fp.Pads():
        pos = p.GetPosition()
        pads.setdefault(p.GetNumber(), []).append((mm(pos.x), mm(pos.y)))
    pads = {k: (sum(a for a, b in v) / len(v), sum(b for a, b in v) / len(v)) for k, v in pads.items()}
    tht = any(p.GetAttribute() in (pcbnew.PAD_ATTRIB_PTH, pcbnew.PAD_ATTRIB_NPTH) for p in fp.Pads())
    return bb, pads, tht

def build(b, outdir, seed=1, iters=60000, route=True, log=print):
    os.makedirs(outdir, exist_ok=True)
    W, H = b.size
    board = pcbnew.BOARD()
    board.SetCopperLayerCount(b.layers)
    # ---------------- nets
    netinfo = {}
    for name in b.nets():
        ni = pcbnew.NETINFO_ITEM(board, name)
        board.Add(ni)
        netinfo[name] = ni
    # ---------------- footprints + placement data
    infos = []
    fps = {}
    geo_cache = {}
    for ref, part in b.parts.items():
        if part.fp not in geo_cache:
            geo_cache[part.fp] = local_geometry(part.fp)
        bb, pads, tht = geo_cache[part.fp]
        fixed = b.fixed.get(ref)
        info = place.PInfo(ref, bb, pads, zone=b.zones.get(part.group), fixed=(fixed[0], fixed[1], fixed[2]) if fixed else None, group=part.group)
        if (fixed and len(fixed) > 3 and fixed[3] == 'bottom') or part.kw.get('side') == 'bottom':
            info.flip = True
            info.rots = (0, 180)
        info.both = tht
        if 'ESP32-C3-MINI-1' in part.fp:
            info.halo = 3.0
        elif 'TQFN' in part.fp or 'SOIC-14' in part.fp:
            info.halo = 1.0
        if part.kw.get('rots'):
            info.rots = part.kw['rots']
        infos.append(info)
    for k, (hx, hy, dia) in enumerate(b.holes):
        h = place.PInfo(f'H{k + 1}', (-dia / 2 - 0.6, -dia / 2 - 0.6, dia / 2 + 0.6, dia / 2 + 0.6), {}, fixed=(hx, hy, 0))
        infos.append(h)
    by = {i.ref: i for i in infos}
    for ref, part in b.parts.items():
        nr = part.kw.get('near')
        if nr:
            by[ref].near.append((nr[0], nr[1], 3.0))
    pn = {n: p for n, p in b.nets().items()}
    t0 = time.time()
    board_rect = (1.0, 1.0, W - 1.0, H - 1.0)
    place.anneal(infos, pn, board_rect, iters=iters, seed=seed, log=log)
    log(f'  placement took {time.time() - t0:.0f} s')
    # ---------------- create footprints
    for info in infos:
        if info.ref not in b.parts:
            continue
        part = b.parts[info.ref]
        fp = load_fp(part.fp)
        fp.SetReference(part.ref)
        fp.SetValue(str(part.value))
        fp.SetPath(pcbnew.KIID_PATH('/' + part.uuid)) if hasattr(pcbnew, 'KIID_PATH') else None
        board.Add(fp)
        fp.SetPosition(pt(info.x, info.y))
        fp.SetOrientationDegrees(info.rot)
        if info.flip:
            fp.Flip(pt(info.x, info.y), True)
            fp.SetOrientationDegrees(-info.rot if info.rot in (90, 270) else info.rot)
        fp.Reference().SetTextSize(VECTOR2I(FromMM(0.8), FromMM(0.8)))
        fp.Reference().SetTextThickness(FromMM(0.12))
        fp.Value().SetVisible(False)
        exp = b.expanded_pins(part)
        for pad in fp.Pads():
            net = exp.get(pad.GetNumber())
            if net:
                pad.SetNet(netinfo[net])
        fps[part.ref] = fp
    # ---------------- outline
    def edge(a, c):
        s = pcbnew.PCB_SHAPE(board)
        s.SetShape(pcbnew.SHAPE_T_SEGMENT)
        s.SetStart(pt(*a)); s.SetEnd(pt(*c))
        s.SetLayer(pcbnew.Edge_Cuts); s.SetWidth(FromMM(0.1))
        board.Add(s)
    if getattr(b, 'round_outline', None):
        s = pcbnew.PCB_SHAPE(board)
        s.SetShape(pcbnew.SHAPE_T_CIRCLE)
        s.SetCenter(pt(W / 2, H / 2)); s.SetEnd(pt(W / 2 + W / 2, H / 2))
        s.SetLayer(pcbnew.Edge_Cuts); s.SetWidth(FromMM(0.1))
        board.Add(s)
    else:
        for a, c in (((0, 0), (W, 0)), ((W, 0), (W, H)), ((W, H), (0, H)), ((0, H), (0, 0))):
            edge(a, c)
    # mounting holes
    for k, (hx, hy, dia) in enumerate(b.holes):
        h = pcbnew.FootprintLoad(fp_path('MountingHole'), 'MountingHole_3.2mm_M3' if dia >= 3 else 'MountingHole_2.2mm_M2')
        h.SetReference(f'H{k + 1}')
        h.Reference().SetVisible(False)
        h.Value().SetVisible(False)
        for gi in list(h.GraphicalItems()):
            if gi.GetLayer() == pcbnew.F_CrtYd:
                h.Remove(gi)
        h.SetPosition(pt(hx, hy))
        board.Add(h)
    return board, infos, fps, netinfo

def pad_obstacles(board, rt, b):
    """Feed every pad of the board to the router; returns the router's net -> pads map."""
    for fp in board.GetFootprints():
        for pad in fp.Pads():
            bb = pad.GetBoundingBox()
            rect = (mm(bb.GetX()) - OFF[0], mm(bb.GetY()) - OFF[1], mm(bb.GetX() + bb.GetWidth()) - OFF[0], mm(bb.GetY() + bb.GetHeight()) - OFF[1])
            layers = []
            if pad.IsOnLayer(pcbnew.F_Cu): layers.append(0)
            if pad.IsOnLayer(pcbnew.B_Cu): layers.append(1)
            if pad.GetAttribute() == pcbnew.PAD_ATTRIB_NPTH:
                layers = [0, 1]
                net = None
            else:
                net = pad.GetNetname() or None
            if not layers:
                continue
            shape = pad.GetShape()
            round_ = shape == pcbnew.PAD_SHAPE_CIRCLE
            if round_:
                cxm, cym = (rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2
                rr = (rect[2] - rect[0]) * 0.33
                ins = (cxm - rr, cym - rr, cxm + rr, cym + rr)
            elif shape == pcbnew.PAD_SHAPE_OVAL:
                # own-net region = inscribed rectangle
                w, h = rect[2] - rect[0], rect[3] - rect[1]
                ins = (rect[0] + w * 0.15, rect[1] + h * 0.15, rect[2] - w * 0.15, rect[3] - h * 0.15)
            else:
                # keep route end points a little inside the copper: a point exactly on a pad edge is not 'connected' for KiCad
                ins = tuple(v for v in (rect[0] + (0.06 if rect[2] - rect[0] > 0.35 else 0), rect[1] + (0.06 if rect[3] - rect[1] > 0.35 else 0),
                                        rect[2] - (0.06 if rect[2] - rect[0] > 0.35 else 0), rect[3] - (0.06 if rect[3] - rect[1] > 0.35 else 0)))
            rt.add_pad(net, rect, layers, round_)
            if net:
                rt.nets[net]['pads'][-1].own = ins
            else:
                rt.pads[-1].margin = 0.15        # hole-to-copper clearance of the mounting holes
        for z in fp.Zones():
            if z.GetIsRuleArea():
                bb = z.GetBoundingBox()
                rt.add_keepout((mm(bb.GetX()) - OFF[0], mm(bb.GetY()) - OFF[1], mm(bb.GetX() + bb.GetWidth()) - OFF[0], mm(bb.GetY() + bb.GetHeight()) - OFF[1]))

def add_escapes(board, rt, b, length=1.4, width=0.2):
    """Fine-pitch module pads get a short fixed escape stub pointing away from the module, so that other
    tracks leave a corridor for them. The stub is treated as a longer pad by the router."""
    rt.escapes = []
    skip = set(b.planes) | {n for n in rt.nets if n in ('GND', '+5V', '+3V3', '+BATT')}
    for fp in board.GetFootprints():
        if 'ESP32-C3-MINI-1' not in str(fp.GetFPID().GetLibItemName()):
            continue
        bb = fp.GetBoundingBox(False, False)
        c = fp.GetPosition()
        mx, my = mm(c.x) - OFF[0], mm(c.y) - OFF[1]
        hx, hy = mm(bb.GetWidth()) / 2, mm(bb.GetHeight()) / 2
        for pad in fp.Pads():
            net = pad.GetNetname()
            if not net or net in skip or pad.GetAttribute() != pcbnew.PAD_ATTRIB_SMD:
                continue
            pos = pad.GetPosition()
            px, py = mm(pos.x) - OFF[0], mm(pos.y) - OFF[1]
            dx, dy = px - mx, py - my
            if abs(dx) / hx > abs(dy) / hy:
                d = (1 if dx > 0 else -1, 0)
            else:
                d = (0, 1 if dy > 0 else -1)
            ln = length
            while ln > 0.3 and not (0.8 <= px + d[0] * ln <= rt.W - 0.8 and 0.8 <= py + d[1] * ln <= rt.H - 0.8):
                ln -= 0.1
            if ln <= 0.3:
                continue
            ex, ey = px + d[0] * ln, py + d[1] * ln
            for rp in rt.nets[net]['pads']:
                if abs((rp.rect[0] + rp.rect[2]) / 2 - px) < 0.05 and abs((rp.rect[1] + rp.rect[3]) / 2 - py) < 0.05:
                    r = rp.rect
                    s = (min(px, ex) - width / 2, min(py, ey) - width / 2, max(px, ex) + width / 2, max(py, ey) + width / 2)
                    rp.rect = (min(r[0], s[0]), min(r[1], s[1]), max(r[2], s[2]), max(r[3], s[3]))
                    rp.own = (ex - 0.1, ey - 0.1, ex + 0.1, ey + 0.1)
                    rt.escapes.append((net, (px, py), (ex, ey), width, 0 if pad.IsOnLayer(pcbnew.F_Cu) else 1))
                    break

LAYER_NAMES = {0: pcbnew.F_Cu, 1: pcbnew.B_Cu}
PLANE_LAYERS = {'F.Cu': pcbnew.F_Cu, 'B.Cu': pcbnew.B_Cu, 'In1.Cu': pcbnew.In1_Cu, 'In2.Cu': pcbnew.In2_Cu}
DEFAULT_W = 0.25

def widths_for(b, net):
    w = b.netclass.get(net, DEFAULT_W)
    out = [w]
    for f in (0.5, 0.3, 0.25, 0.2):
        if f < out[-1] - 1e-6:
            out.append(f)
    return out

def route_board(b, board, log=print, passes=6):
    W, H = b.size
    rt = router.Router(W, H, res=0.1, clear=b.extra.get('route_clear', 0.15), via_d=0.6, via_hole=0.3)
    if getattr(b, 'round_outline', None):
        rt.circle = (W / 2, H / 2, W / 2)
    pad_obstacles(board, rt, b)
    add_escapes(board, rt, b)
    for (x1, y1, x2, y2, layers) in b.keepouts:
        rt.add_keepout((x1, y1, x2, y2))
    planes = {n: l for n, l in b.planes.items() if n in rt.nets}
    rt.plane_first = not b.extra.get('plane_last', False)      # plane stubs first (inner-plane boards need every pad's via early)
    skip = {}
    for n, l in planes.items():
        skip[n] = 0 if l == 'F.Cu' else (1 if l == 'B.Cu' else None)
    t0 = time.time()
    fails = rt.route_all(list(planes), lambda n: widths_for(b, n), passes=passes, log=log, skip_layer=skip)
    if b.layers == 2 and 'GND' in planes and b.extra.get('gnd_both', True):
        n = rt.stitch_vias('GND', pitch=b.extra.get('stitch', 7.0))
        log(f'  {n} ground stitching vias')
    log(f'  routing took {time.time() - t0:.0f} s, {len(fails)} unrouted')
    return rt, fails

def write_copper(b, board, rt, netinfo):
    for (net, a, c, w, l) in getattr(rt, 'escapes', []):
        if net in rt.segs or net in rt.vias:
            t = pcbnew.PCB_TRACK(board)
            t.SetStart(pt(*a)); t.SetEnd(pt(*c))
            t.SetWidth(FromMM(w)); t.SetLayer(LAYER_NAMES[l])
            t.SetNet(netinfo[net])
            board.Add(t)
    for net, segs in rt.segs.items():
        for (l, a, c, w) in segs:
            t = pcbnew.PCB_TRACK(board)
            t.SetStart(pt(*a)); t.SetEnd(pt(*c))
            t.SetWidth(FromMM(w)); t.SetLayer(LAYER_NAMES[l])
            t.SetNet(netinfo[net])
            board.Add(t)
    for net, vias in rt.vias.items():
        for (x, y) in vias:
            v = pcbnew.PCB_VIA(board)
            v.SetPosition(pt(x, y))
            v.SetWidth(FromMM(rt.via_d)); v.SetDrill(FromMM(rt.via_hole))
            v.SetViaType(pcbnew.VIATYPE_THROUGH)
            v.SetLayerPair(pcbnew.F_Cu, pcbnew.B_Cu)
            v.SetNet(netinfo[net])
            board.Add(v)

def add_zone(board, net, layer, rect, netinfo, clearance=0.2, minw=0.25, thermal=True):
    z = pcbnew.ZONE(board)
    z.SetLayer(layer)
    z.SetNet(netinfo[net])
    x1, y1, x2, y2 = rect
    for (x, y) in ((x1, y1), (x2, y1), (x2, y2), (x1, y2)):
        z.AppendCorner(pt(x, y), -1)
    z.SetMinThickness(FromMM(minw))
    z.SetLocalClearance(FromMM(clearance))
    z.SetPadConnection(pcbnew.ZONE_CONNECTION_THERMAL if thermal else pcbnew.ZONE_CONNECTION_FULL)
    z.SetThermalReliefGap(FromMM(0.25))
    z.SetThermalReliefSpokeWidth(FromMM(0.4))
    z.SetIslandRemovalMode(pcbnew.ISLAND_REMOVAL_MODE_ALWAYS)
    board.Add(z)
    return z

def add_keepout(board, rect, layers=('F.Cu', 'B.Cu')):
    z = pcbnew.ZONE(board)
    ls = pcbnew.LSET()
    for l in layers:
        ls.AddLayer(PLANE_LAYERS[l])
    z.SetLayerSet(ls)
    x1, y1, x2, y2 = rect
    for (x, y) in ((x1, y1), (x2, y1), (x2, y2), (x1, y2)):
        z.AppendCorner(pt(x, y), -1)
    z.SetIsRuleArea(True)
    z.SetDoNotAllowCopperPour(True); z.SetDoNotAllowTracks(True); z.SetDoNotAllowVias(True)
    z.SetDoNotAllowPads(False); z.SetDoNotAllowFootprints(False)
    board.Add(z)

def finish(b, board, netinfo, outdir, log=print):
    W, H = b.size
    m = 0.3
    for net, lname in b.planes.items():
        if net not in netinfo:
            continue
        rect = b.plane_regions.get(net, (m, m, W - m, H - m))
        add_zone(board, net, PLANE_LAYERS[lname], rect, netinfo)
        if b.layers == 2 and net == 'GND' and b.extra.get('gnd_both', True):
            other = 'F.Cu' if lname == 'B.Cu' else 'B.Cu'
            add_zone(board, net, PLANE_LAYERS[other], rect, netinfo)
    for (x1, y1, x2, y2, layers) in b.keepouts:
        add_keepout(board, (x1, y1, x2, y2))
    # silkscreen texts
    for (text, x, y, size, side) in b.silk:
        t = pcbnew.PCB_TEXT(board)
        t.SetText(text); t.SetPosition(pt(x, y))
        t.SetTextSize(VECTOR2I(FromMM(size), FromMM(size))); t.SetTextThickness(FromMM(size * 0.15))
        t.SetLayer(pcbnew.F_SilkS if side == 'top' else pcbnew.B_SilkS)
        if side != 'top':
            t.SetMirrored(True)
        board.Add(t)
    path = f'{outdir}/{b.name}.kicad_pcb'
    tb = board.GetTitleBlock()
    tb.SetTitle(b.title); tb.SetRevision('A'); tb.SetCompany('DetBMX'); tb.SetDate(time.strftime('%Y-%m-%d'))
    for i, n in enumerate(b.notes[:4]):
        tb.SetComment(i, n)
    pcbnew.SaveBoard(path, board)
    write_project_rules(b, outdir)
    fix_model_paths(path)
    board = pcbnew.LoadBoard(path)           # reload so the board knows its project (the zone filler needs it)
    board.BuildConnectivity()
    filler = pcbnew.ZONE_FILLER(board)
    filler.Fill(board.Zones())
    pcbnew.SaveBoard(path, board)
    fix_model_paths(path)
    prune_dangling_vias(path, log)
    prune_floating_stitches(path, log)
    return path

def prune_dangling_vias(path, log=print):
    """Stitching vias that fell into a zone island touch copper on one layer only: remove them (they carry no signal)."""
    import re, tempfile, os
    board = pcbnew.LoadBoard(path)
    rep = tempfile.mktemp(suffix='.rpt')
    pcbnew.WriteDRCReport(board, rep, pcbnew.EDA_UNITS_MILLIMETRES, True)
    txt = open(rep).read(); os.unlink(rep)
    spots = []
    for blk in re.split(r'(?m)^\[', txt):
        if blk.startswith('via_dangling'):
            spots += [(float(a), float(b)) for a, b in re.findall(r'@\(([-\d.]+) mm, ([-\d.]+) mm\): Via', blk)]
    if not spots:
        return 0
    n = 0
    for t in list(board.GetTracks()):
        if t.GetClass() != 'PCB_VIA':
            continue
        c = t.GetPosition()
        if any(abs(ToMM(c.x) - x) < 0.01 and abs(ToMM(c.y) - y) < 0.01 for x, y in spots):
            # only if no track ends at it
            if not any(o is not t and o.GetClass() == 'PCB_TRACK' and (o.GetStart() == c or o.GetEnd() == c) for o in board.GetTracks()):
                board.Remove(t); n += 1
    if n:
        board.BuildConnectivity()
        pcbnew.ZONE_FILLER(board).Fill(board.Zones())
        pcbnew.SaveBoard(path, board)
        fix_model_paths(path)
        log(f'  removed {n} dangling stitching vias')
    return n

def plane_analysis(board, net):
    """Connectivity of one plane net as the zone fill left it: union-find over fill pieces, vias, tracks and pads.
    Returns None when the net has no zone, else dict(pieces, find, items, n0, piece_at)."""
    copper_layers = (pcbnew.F_Cu, pcbnew.B_Cu)
    zones = {z.GetFirstLayer(): z for z in board.Zones() if z.GetNetname() == net}
    if any(ly not in copper_layers for ly in zones):
        return None                                   # inner-layer planes: every stub via reaches the plane, nothing to analyse
    pieces = []                                       # (layer, outline, holes, bbox)
    for ly, z in zones.items():
        fs = z.GetFilledPolysList(ly)
        for i in range(fs.OutlineCount()):
            o = fs.Outline(i)
            pieces.append((ly, o, [fs.Hole(i, k) for k in range(fs.HoleCount(i))], o.BBox()))
    if not pieces:
        return None
    def piece_at(ly, pos):
        for i, (pl, o, holes, bb) in enumerate(pieces):
            if pl == ly and bb.Contains(pos) and o.PointInside(pos) and not any(h.PointInside(pos) for h in holes):
                return i
        return None
    items = []                                        # (kind, obj, [(layer, pos)])
    for t in board.GetTracks():
        if t.GetNetname() != net:
            continue
        if t.GetClass() == 'PCB_VIA':
            items.append(('via', t, [(l, t.GetPosition()) for l in copper_layers]))
        else:
            items.append(('track', t, [(t.GetLayer(), t.GetStart()), (t.GetLayer(), t.GetEnd())]))
    for fp in board.GetFootprints():
        for pad in fp.Pads():
            if pad.GetNetname() == net:
                items.append(('pad', pad, [(l, pad.GetPosition()) for l in copper_layers if pad.IsOnLayer(l)]))
    n0 = len(pieces)
    parent = list(range(n0 + len(items)))
    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]; a = parent[a]
        return a
    def union(a, c):
        parent[find(a)] = find(c)
    spots = {}
    for k, (kind, obj, locs) in enumerate(items):
        for (ly, pos) in locs:
            i = piece_at(ly, pos)
            if i is not None:
                union(n0 + k, i)
            elif kind == 'pad':                       # thermal relief: the pad sits in a hole, spokes join the fill around it
                bb = obj.GetBoundingBox()
                hx, hy = bb.GetWidth() / 2, bb.GetHeight() / 2
                for (dx, dy) in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    for extra in (0.35, 0.45):
                        e = FromMM(extra)
                        j = piece_at(ly, VECTOR2I(int(pos.x + dx * (hx + e)), int(pos.y + dy * (hy + e))))
                        if j is not None:
                            union(n0 + k, j)
            spots.setdefault((ly, pos.x, pos.y), []).append(n0 + k)
    for ids in spots.values():
        for a in ids[1:]:
            union(ids[0], a)
    for k, (kind, obj, locs) in enumerate(items):    # tracks that end anywhere on a pad
        if kind != 'pad':
            continue
        for k2, (kind2, obj2, locs2) in enumerate(items):
            if kind2 == 'track':
                for (ly, pos) in locs2:
                    if obj.IsOnLayer(ly) and obj.HitTest(pos):
                        union(n0 + k, n0 + k2)
    return dict(pieces=pieces, find=find, items=items, n0=n0, piece_at=piece_at)

def prune_floating_stitches(path, log=print, nets=None):
    """Removes stitching vias (vias with no track) whose zone fragments hold no pad: they float and show up as
    unconnected zone pieces."""
    board = pcbnew.LoadBoard(path)
    board.BuildConnectivity()
    nets = nets or sorted({z.GetNetname() for z in board.Zones() if z.GetNetname()})
    removed = 0
    for net in nets:
        an = plane_analysis(board, net)
        if not an:
            continue
        find, items, n0 = an['find'], an['items'], an['n0']
        pad_roots = {find(n0 + k) for k, (kind, obj, locs) in enumerate(items) if kind == 'pad'}
        track_ends = {(pos.x, pos.y) for (kind, obj, locs) in items if kind == 'track' for (ly, pos) in locs}
        for k, (kind, obj, locs) in enumerate(items):
            if kind == 'via' and find(n0 + k) not in pad_roots and (obj.GetPosition().x, obj.GetPosition().y) not in track_ends:
                board.Remove(obj); removed += 1
    if removed:
        board.BuildConnectivity()
        pcbnew.ZONE_FILLER(board).Fill(board.Zones())
        pcbnew.SaveBoard(path, board)
        fix_model_paths(path)
        log(f'  removed {removed} floating stitching vias')
    return removed

def repair_plane_islands(b, path, rt, netinfo, log=print):
    """Pads of a plane net that ended up in a fill fragment cut off from the rest of the plane get a short track to the
    main fragment (found with the router, so it respects all clearances)."""
    if rt is None:
        return 0
    fixed = 0
    for net in sorted(b.planes):
        for attempt in range(3):
            board = pcbnew.LoadBoard(path)
            board.BuildConnectivity()
            an = plane_analysis(board, net)
            if not an:
                break
            find, items, n0, pieces, piece_at = an['find'], an['items'], an['n0'], an['pieces'], an['piece_at']
            groups = {}
            for k, (kind, obj, locs) in enumerate(items):
                groups.setdefault(find(n0 + k), []).append(k)
            sizes = {}
            for i in range(n0):
                sizes[find(i)] = sizes.get(find(i), 0) + pieces[i][1].Area()
            if not sizes:
                break
            main = max(sizes, key=lambda r: abs(sizes[r]) if True else 0)
            main = max(sizes, key=lambda r: len(groups.get(r, [])))
            bad = [r for r in groups if r != main and any(items[k][0] == 'pad' for k in groups[r])]
            if not bad:
                break
            nseg = {n: len(v) for n, v in rt.segs.items()}
            nvia = {n: len(v) for n, v in rt.vias.items()}
            done_any = False
            for r in bad:
                for k in groups[r]:
                    kind, pad, locs = items[k]
                    if kind != 'pad':
                        continue
                    pos = pad.GetPosition()
                    px, py = mm(pos.x) - OFF[0], mm(pos.y) - OFF[1]
                    rp = None
                    for cand in rt.nets[net]['pads']:
                        if abs((cand.rect[0] + cand.rect[2]) / 2 - px) < 0.3 and abs((cand.rect[1] + cand.rect[3]) / 2 - py) < 0.3:
                            rp = cand; break
                    if rp is None:
                        continue
                    goals = set()
                    for ly, l in ((pcbnew.F_Cu, 0), (pcbnew.B_Cu, 1)):
                        for i in range(int((px - 7) / 0.2), int((px + 7) / 0.2) + 1):
                            for j in range(int((py - 7) / 0.2), int((py + 7) / 0.2) + 1):
                                q = pt(i * 0.2, j * 0.2)
                                idx = piece_at(ly, q)
                                if idx is not None and find(idx) == main:
                                    goals.add((l, int(round(i * 2)), int(round(j * 2))))
                    if not goals:
                        continue
                    for width in (0.25, 0.2):
                        tb, vb = rt._masks(net, width)
                        src = rt._pad_state(rp, width)
                        for (l, i, j) in src:
                            tb[l][i, j] = False
                        gl = {(l, i, j) for (l, i, j) in goals if not tb[l][i, j]}      # an end point must keep its clearances
                        if not gl:
                            continue
                        res = rt._astar(src, gl, None, tb, vb, width, limit=80000)
                        if res:
                            path_, _ = res
                            rt._commit(net, path_, width)
                            done_any = True
                            fixed += 1
                            break
            if not done_any:
                break
            for n, segs in rt.segs.items():
                for (l, a, c, w) in segs[nseg.get(n, 0):]:
                    t = pcbnew.PCB_TRACK(board)
                    t.SetStart(pt(*a)); t.SetEnd(pt(*c)); t.SetWidth(FromMM(w)); t.SetLayer(LAYER_NAMES[l]); t.SetNet(board.FindNet(n))
                    board.Add(t)
            for n, vias in rt.vias.items():
                for (x, y) in vias[nvia.get(n, 0):]:
                    v = pcbnew.PCB_VIA(board)
                    v.SetPosition(pt(x, y)); v.SetWidth(FromMM(rt.via_d)); v.SetDrill(FromMM(rt.via_hole))
                    v.SetViaType(pcbnew.VIATYPE_THROUGH); v.SetLayerPair(pcbnew.F_Cu, pcbnew.B_Cu); v.SetNet(board.FindNet(n))
                    board.Add(v)
            board.BuildConnectivity()
            pcbnew.ZONE_FILLER(board).Fill(board.Zones())
            pcbnew.SaveBoard(path, board)
            fix_model_paths(path)
    if fixed:
        log(f'  repaired {fixed} plane pads cut off from their plane')
    return fixed

LOCAL_MODELS = {   # stock 3D models that the KiCad 7 library does not ship -> simple models in hardware/lib/3dmodels
    'Connector_USB.3dshapes/USB_C_Receptacle_HRO_TYPE-C-31-M-12.wrl': 'usbc_hro_31m12.wrl',
    'Fuse.3dshapes/Fuse_1812_4532Metric.wrl': 'fuse_1812.wrl',
    'OptoDevice.3dshapes/ST_VL53L0X.wrl': 'vl53l0x.wrl',
    'Package_DFN_QFN.3dshapes/TQFN-16-1EP_3x3mm_P0.5mm_EP1.23x1.23mm.wrl': 'tqfn16_3x3.wrl',
}

def fix_model_paths(path):
    """KiCad 7 variable name for the stock models, and local models for the few that are missing."""
    t = open(path).read()
    t = t.replace('${KICAD6_3DMODEL_DIR}', '${KICAD7_3DMODEL_DIR}')
    for old, new in LOCAL_MODELS.items():
        for var in ('${KICAD7_3DMODEL_DIR}/', ):
            t = t.replace(var + old, '${KIPRJMOD}/../../lib/3dmodels/' + new)
    open(path, 'w').write(t)

def write_project_rules(b, outdir):
    """Project file with the board rules, so KiCad's DRC and the editor use them."""
    p = f'{outdir}/{b.name}.kicad_pro'
    pro = json.load(open(p)) if os.path.exists(p) else {'meta': {'filename': f'{b.name}.kicad_pro', 'version': 1}}
    pro['board'] = {'design_settings': {'rules': {
        'min_clearance': 0.15, 'min_track_width': 0.2, 'min_via_diameter': 0.5, 'min_through_hole_diameter': 0.3,
        'min_via_annular_width': 0.1, 'min_copper_edge_clearance': 0.3, 'min_hole_clearance': 0.25, 'min_hole_to_hole': 0.25,
        'min_silk_clearance': 0.0, 'min_text_height': 0.8, 'min_text_thickness': 0.12, 'min_connection': 0.0,
        'min_microvia_diameter': 0.2, 'min_microvia_drill': 0.1, 'min_resolved_spokes': 1, 'min_groove_width': 0.0,
        'solder_mask_clearance': 0.0, 'solder_mask_min_width': 0.0, 'solder_mask_to_copper_clearance': 0.0},
        'defaults': {'board_outline_line_width': 0.1, 'copper_line_width': 0.2, 'copper_text_size_h': 1.5, 'copper_text_size_v': 1.5,
                     'copper_text_thickness': 0.3, 'silk_line_width': 0.12, 'silk_text_size_h': 0.8, 'silk_text_size_v': 0.8,
                     'silk_text_thickness': 0.12, 'other_line_width': 0.1},
        'rule_severities': {'silk_overlap': 'ignore', 'silk_over_copper': 'ignore', 'silk_edge_clearance': 'ignore',
                            'starved_thermal': 'warning', 'lib_footprint_issues': 'ignore', 'lib_footprint_mismatch': 'ignore'}}}
    pro['net_settings'] = {'classes': [{'name': 'Default', 'clearance': 0.15, 'track_width': 0.25, 'via_diameter': 0.6, 'via_drill': 0.3,
                                          'diff_pair_gap': 0.25, 'diff_pair_via_gap': 0.25, 'diff_pair_width': 0.2,
                                          'microvia_diameter': 0.3, 'microvia_drill': 0.1, 'wire_width': 6, 'bus_width': 12,
                                          'line_style': 0, 'pcb_color': 'rgba(0, 0, 0, 0.000)', 'schematic_color': 'rgba(0, 0, 0, 0.000)'}],
                           'meta': {'version': 3}, 'net_colors': None}
    json.dump(pro, open(p, 'w'), indent=2)

def make(b, outdir, seed=1, iters=60000, route=True, log=print, passes=6):
    board, infos, fps, netinfo = build(b, outdir, seed=seed, iters=iters, log=log)
    fails = []
    rt = None
    if route:
        rt, fails = route_board(b, board, log=log, passes=passes)
        write_copper(b, board, rt, netinfo)
    path = finish(b, board, netinfo, outdir, log=log)
    write_project_rules(b, outdir)
    if route and rt is not None:
        if repair_plane_islands(b, path, rt, netinfo, log=log):
            prune_floating_stitches(path, log)
    return path, fails, rt
