"""Independent check of a JLCPCB fabrication zip, without KiCad: it reads the Gerber and drill files the way a fabricator's
software does and compares them with the board's order sheet and the JLCPCB limits.

Needs the `gerbonara` package (pip install gerbonara). Usage:
    gerbercheck.py <board>-jlcpcb.zip <board>-order.json [--png outprefix]
Prints one line per check and exits 1 if any failed. With --png it also writes <outprefix>-top.svg/.png and -bottom.
"""
import sys, os, json, zipfile, tempfile, warnings, subprocess, shutil
warnings.filterwarnings('ignore')
from gerbonara import GerberFile, ExcellonFile, LayerStack

LIM = {'track': 0.10, 'silk_line': 0.15, 'drill_pth': 0.15, 'drill_npth': 0.50}
DESIGN = {'track': 0.20, 'silk_line': 0.15, 'drill_pth': 0.30, 'drill_npth': 0.50}

def widths(gf):
    """Stroke widths used by the lines and arcs of a Gerber layer (mm)."""
    out = []
    for o in gf.objects:
        n = type(o).__name__
        if n in ('Line', 'Arc'):
            a = o.aperture
            d = getattr(a, 'diameter', None)
            if d is None:
                d = getattr(a, 'w', None)
            if d is not None:
                out.append(float(d))
    return out

def run(zpath, jpath, png=None):
    order = json.load(open(jpath))
    d = tempfile.mkdtemp(prefix='gcheck-')
    res = []
    def check(ok, text):
        res.append((bool(ok), text)); print(('ok    ' if ok else 'FAIL  ') + text)
    try:
        zipfile.ZipFile(zpath).extractall(d)
        files = sorted(os.listdir(d))
        name = order['board']
        g = {f[len(name) + 1:-4]: GerberFile.open(f'{d}/{f}') for f in files if f.endswith('.gbr') and f.startswith(name + '-')}   # <board>-<layer>.gbr; the board's name has hyphens itself
        expect = ['F_Cu', 'B_Cu', 'F_Mask', 'B_Mask', 'F_Silkscreen', 'B_Silkscreen', 'Edge_Cuts'] + (['In1_Cu', 'In2_Cu'] if order['layers'] == 4 else [])
        check(all(k in g for k in expect), f'layers present: {", ".join(k for k in expect if k in g)}')
        check(all(g[k].unit.name == 'millimeter' if hasattr(g[k].unit, 'name') else True for k in g), 'all files are in millimetres')
        # outline = the declared size
        (x1, y1), (x2, y2) = g['Edge_Cuts'].bounding_box('mm')
        w, h = x2 - x1, y2 - y1
        sw, sh = order['size_mm']
        check(abs(w - sw) < 0.3 and abs(h - sh) < 0.3, f'outline {w:.1f} x {h:.1f} mm, the order sheet says {sw} x {sh}')
        # copper
        for k in [k for k in expect if k.endswith('Cu')]:
            ws = widths(g[k])
            n_reg = sum(1 for o in g[k].objects if type(o).__name__ == 'Region')
            check(len(g[k].objects) > 0, f'{k}: {len(g[k].objects)} objects ({len(ws)} tracks, {n_reg} copper areas)')
            if ws:
                check(min(ws) >= DESIGN['track'] - 1e-3, f'{k}: narrowest track {min(ws):.3f} mm (JLCPCB limit {LIM["track"]}, design {DESIGN["track"]})')
        # silkscreen
        for k in ('F_Silkscreen', 'B_Silkscreen'):
            ws = widths(g[k])
            if ws:
                check(min(ws) >= DESIGN['silk_line'] - 1e-3, f'{k}: thinnest stroke {min(ws):.3f} mm (JLCPCB minimum {LIM["silk_line"]})')
        # drills
        def tools(path):
            e = ExcellonFile.open(path)
            fl = [o for o in e.objects if type(o).__name__ == 'Flash']
            ln = [o for o in e.objects if type(o).__name__ == 'Line']
            return e, fl, ln
        pth = [f for f in files if f.endswith('-PTH.drl') and not f.endswith('-NPTH.drl')]
        npth = [f for f in files if f.endswith('-NPTH.drl')]
        check(len(pth) == 1, 'a plated drill file')
        e, fl, ln = tools(f'{d}/{pth[0]}')
        want = order['holes'].get('via', 0) + order['holes'].get('pth', 0)
        check(len(fl) + len(ln) == want, f'plated drill hits {len(fl)} round + {len(ln)} slots = {len(fl) + len(ln)}; the board has {want} (vias + plated pads)')
        dm = [o.aperture.diameter for o in fl] + [o.aperture.diameter for o in ln]
        check(min(dm) >= DESIGN['drill_pth'] - 1e-3, f'smallest plated hole {min(dm):.2f} mm (JLCPCB limit {LIM["drill_pth"]}, design {DESIGN["drill_pth"]})')
        inside = all(x1 - 0.01 <= o.x <= x2 + 0.01 and y1 - 0.01 <= o.y <= y2 + 0.01 for o in fl)
        check(inside, 'every plated hole lies inside the outline')
        nn = order['holes'].get('npth', 0)
        if npth:
            e2, fl2, ln2 = tools(f'{d}/{npth[0]}')
            check(len(fl2) + len(ln2) == nn, f'non-plated drill hits {len(fl2) + len(ln2)}; the board has {nn}')
            dm2 = [o.aperture.diameter for o in fl2]
            if dm2:
                check(min(dm2) >= DESIGN['drill_npth'] - 1e-3, f'smallest non-plated hole {min(dm2):.2f} mm (JLCPCB minimum {LIM["drill_npth"]})')
        else:
            check(nn == 0, 'no non-plated holes on the board, none in the files')
        if png:
            stack = LayerStack.open(d, board_name=name)
            for side in ('top', 'bottom'):
                svg = f'{png}-{side}.svg'
                open(svg, 'w').write(str(stack.to_pretty_svg(side=side)))
                if shutil.which('rsvg-convert'):
                    subprocess.run(['rsvg-convert', '-w', '1800', svg, '-o', f'{png}-{side}.png'], check=True)
    finally:
        shutil.rmtree(d, ignore_errors=True)
    bad = [t for ok, t in res if not ok]
    return bad

if __name__ == '__main__':
    png = sys.argv[sys.argv.index('--png') + 1] if '--png' in sys.argv else None
    bad = run(sys.argv[1], sys.argv[2], png)
    print('RESULT:', 'all checks passed' if not bad else f'{len(bad)} failed')
    sys.exit(1 if bad else 0)
