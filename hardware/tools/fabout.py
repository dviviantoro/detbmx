"""Fabrication files for JLCPCB.

Usage: fabout.py <variant> <board> <board.kicad_pcb> <outdir>

Writes into <outdir>:
  <board>-jlcpcb.zip     Gerber files (copper, solder mask, silkscreen, outline) and Excellon drill files, in one flat zip
  <board>-parts.csv      the parts of the board, grouped, for buying them (no supplier part numbers: see hardware/README.md)
  <board>-order.json     what to enter on JLCPCB's order page, and the numbers the website shows

Settings, as JLCPCB's KiCad guide asks for them: Gerber X2, millimetres, 4.6 format, solder mask subtracted from silkscreen,
reference designators plotted, values not; drill files in Excellon, plated and non-plated holes in separate files, ovals as
G85 slots, absolute origin (the same origin as the Gerber files).
"""
import sys, os, re, json, zipfile, subprocess, shutil, tempfile, collections, csv
import pcbnew, jlc

KC = os.environ.get('KICAD_CLI', 'kicad-cli')

def sh(*a):
    r = subprocess.run(list(a), capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(' '.join(a) + '\n' + r.stdout + r.stderr)
    return r.stdout

def pitch_of(board):
    """Smallest centre-to-centre distance between neighbouring SMD pads of one part (mm): a hint for the surface finish."""
    best = 99.0
    for fp in board.GetFootprints():
        pads = [p for p in fp.Pads() if p.GetAttribute() == pcbnew.PAD_ATTRIB_SMD and p.GetNumber()]
        if len(pads) < 6:
            continue
        for i, a in enumerate(pads):
            pa = a.GetPosition()
            for b in pads[i + 1:]:
                pb = b.GetPosition()
                d = pcbnew.ToMM(((pa.x - pb.x) ** 2 + (pa.y - pb.y) ** 2) ** 0.5)
                if 0.2 < d < best and a.GetNetname() != b.GetNetname():
                    best = d
    return best

def run(variant, name, pcb, outdir, log=print):
    os.makedirs(outdir, exist_ok=True)
    board = pcbnew.LoadBoard(pcb)
    nl = board.GetCopperLayerCount()
    layers = ['F.Cu'] + (['In1.Cu', 'In2.Cu'] if nl == 4 else []) + ['B.Cu', 'F.Mask', 'B.Mask', 'F.SilkS', 'B.SilkS', 'Edge.Cuts']
    tmp = tempfile.mkdtemp(prefix='fab-')
    try:
        sh(KC, 'pcb', 'export', 'gerbers', '--layers', ','.join(layers), '--subtract-soldermask', '--no-netlist',
           '--no-protel-ext', '--exclude-value', '-o', tmp + '/', pcb)
        sh(KC, 'pcb', 'export', 'drill', '--format', 'excellon', '--excellon-separate-th', '--excellon-oval-format', 'alternate',
           '--excellon-units', 'mm', '--excellon-zeros-format', 'decimal', '--drill-origin', 'absolute', '-o', tmp + '/', pcb)
        files = sorted(f for f in os.listdir(tmp) if f.endswith(('.gbr', '.drl')))
        # KiCad names them <board>-F_Cu.gbr, <board>-F_Silkscreen.gbr, <board>-Edge_Cuts.gbr, <board>-PTH.drl, <board>-NPTH.drl
        need = ['F_Cu.gbr', 'B_Cu.gbr', 'F_Mask.gbr', 'B_Mask.gbr', 'F_Silkscreen.gbr', 'B_Silkscreen.gbr', 'Edge_Cuts.gbr', 'PTH.drl']
        if nl == 4:
            need += ['In1_Cu.gbr', 'In2_Cu.gbr']
        missing = [n for n in need if not any(f.endswith('-' + n) for f in files)]
        if missing:
            raise RuntimeError(f'{name}: missing {missing} in {files}')
        zpath = f'{outdir}/{name}-jlcpcb.zip'
        if os.path.exists(zpath):
            os.remove(zpath)
        with zipfile.ZipFile(zpath, 'w', zipfile.ZIP_DEFLATED) as z:
            for f in files:
                z.write(f'{tmp}/{f}', f)
        zfiles = files
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    # parts list
    rows = collections.OrderedDict()
    for fp in sorted(board.GetFootprints(), key=lambda f: (re.sub(r'\d+', '', f.GetReference()), int(re.sub(r'\D', '', f.GetReference()) or 0))):
        ref, val = fp.GetReference(), fp.GetValue()
        fpn = str(fp.GetFPID().GetLibItemName())
        if ref.startswith('#') or fp.GetAttributes() & pcbnew.FP_EXCLUDE_FROM_BOM:
            continue
        kind = 'through-hole' if fp.GetAttributes() & pcbnew.FP_THROUGH_HOLE else ('SMD' if fp.GetAttributes() & pcbnew.FP_SMD else 'other')
        rows.setdefault((val, fpn, kind), []).append(ref)
    with open(f'{outdir}/{name}-parts.csv', 'w', newline='') as f:
        w = csv.writer(f)
        w.writerow(['Value', 'Designators', 'Quantity', 'Footprint', 'Mounting'])
        for (val, fpn, kind), refs in rows.items():
            w.writerow([val, ' '.join(refs), len(refs), fpn, kind])
    # order sheet
    bb = board.GetBoardEdgesBoundingBox()
    size = (round(pcbnew.ToMM(bb.GetWidth()), 1), round(pcbnew.ToMM(bb.GetHeight()), 1))
    pitch = pitch_of(board)
    holes = collections.Counter()
    for t in board.GetTracks():
        if t.GetClass() == 'PCB_VIA':
            holes['via'] += 1
    for p in board.GetPads():
        if p.GetDrillSize().x > 0:
            holes['npth' if p.GetAttribute() == pcbnew.PAD_ATTRIB_NPTH else 'pth'] += 1
    errs, warns, info = jlc.check(pcb)
    tracks = [pcbnew.ToMM(t.GetWidth()) for t in board.GetTracks() if t.GetClass() != 'PCB_VIA']
    vias = [(pcbnew.ToMM(t.GetDrillValue()), pcbnew.ToMM(t.GetWidth())) for t in board.GetTracks() if t.GetClass() == 'PCB_VIA']
    drills = [pcbnew.ToMM(p.GetDrillSize().x) for p in board.GetPads() if p.GetDrillSize().x > 0] + [v[0] for v in vias]
    order = {
        'board': name, 'variant': variant, 'layers': nl, 'size_mm': list(size), 'thickness_mm': 1.6,
        'copper': '1 oz outer' + (', 0.5 oz inner' if nl == 4 else ''),
        'stackup': 'JLC04161H-7628' if nl == 4 else None,
        'finish': 'ENIG' if pitch <= 0.55 else 'HASL, lead-free',
        'pitch_mm': round(pitch, 2) if pitch < 99 else None,
        'finish_why': (f'fine pitch parts ({pitch:.2f} mm between pads): a flat finish helps' if pitch <= 0.55 else 'no pad pitch under 0.65 mm'),
        'min_track_mm': round(min(tracks), 2), 'min_via': [round(min(v[0] for v in vias), 2), round(min(v[1] for v in vias), 2)] if vias else None,
        'min_drill_mm': round(min(drills), 2), 'holes': dict(holes),
        'files': zfiles, 'zip': f'{name}-jlcpcb.zip', 'zip_bytes': os.path.getsize(zpath),
        'check': {'errors': len(errs), 'warnings': warns},
        'jlcpcb_limits_checked': sorted(jlc.RULES),
    }
    json.dump(order, open(f'{outdir}/{name}-order.json', 'w'), indent=1)
    log(f'{variant}/{name}: {len(zfiles)} files in the zip ({os.path.getsize(zpath) // 1024} KB), {order["finish"]}, '
        f'{len(errs)} errors, {len(warns)} warnings')
    return order

if __name__ == '__main__':
    variant, name, pcb, outdir = sys.argv[1:5]
    run(variant, name, pcb, outdir)
