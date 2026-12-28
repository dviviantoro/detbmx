#!/usr/bin/env python3
"""Puts the hardware on the website: docs/hardware/.

Reads hardware/ (the boards, made by hardware/tools) and hardware/enclosure/ (the cases, made by build.py there),
and writes what the page #hardware shows:

  docs/hardware/hardware.json            the list of boards and cases the page builds itself from
  docs/hardware/pdf/                     the four complete PDFs (the same files as hardware/*.pdf)
  docs/hardware/<variant>/<board>/       pictures as WebP (3D, top, bottom, board, copper, schematic), the two PDFs and the
                                         JLCPCB files (the Gerber zip, the parts list, the check report) from hardware/fabrication/
  docs/hardware/cases/<variant>/<dev>/   case.json and the STL files of the case

Run it again after the boards or the cases change. Needs Pillow (with WebP) and pdftoppm (poppler).
    python3 tools/build-hardware-site.py
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HW = os.path.join(ROOT, 'hardware')
ENC = os.path.join(HW, 'enclosure')
OUT = os.path.join(ROOT, 'docs', 'hardware')

VARIANTS = ('modular', 'raw')
# picture -> (file in the board folder, widest side in px)
PICTURES = {
    'iso': ('{b}-3d-iso.png', 1500),
    'top': ('{b}-3d-top.png', 1500),
    'bottom': ('{b}-3d-bottom.png', 1500),
    'pcb': ('{b}-pcb-top.png', 1800),
    'copper': ('{b}-pcb-copper.png', 1800),
}
DEVICES = ('detbmx-gate', 'detbmx-light', 'detbmx-display', 'detbmx-checkpoint')


def webp(src_png, dst, width):
    im = Image.open(src_png)
    if im.mode not in ('RGB', 'RGBA'):
        im = im.convert('RGB')
    if im.width > width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    im.save(dst, 'WEBP', quality=82, method=6)
    return im.size


def pdf_to_webp(pdf, dst, width):
    with tempfile.TemporaryDirectory() as tmp:
        stem = os.path.join(tmp, 'p')
        subprocess.run(['pdftoppm', '-r', '170', '-png', '-singlefile', pdf, stem], check=True)
        return webp(stem + '.png', dst, width)


def read_board_table():
    """The tables of hardware/README.md: board id -> (qty, size, layers, parts, nets, drc, netlist) per variant."""
    text = open(os.path.join(HW, 'README.md')).read()
    out = {'modular': {}, 'raw': {}}
    section = None
    for line in text.splitlines():
        if line.startswith('### Modular'):
            section = 'modular'
        elif line.startswith('### Raw'):
            section = 'raw'
        elif line.startswith('## '):
            section = None
        elif section and line.startswith('| ['):
            cells = [c.strip() for c in line.strip().strip('|').split('|')]
            m = re.match(r'\[(.+?)\]\((.+?)/\)', cells[0])
            bid = m.group(2).split('/')[-1]
            out[section][bid] = dict(name=m.group(1), qty=int(cells[1]), size=cells[2], layers=int(cells[3]),
                                     parts=int(cells[4]), nets=int(cells[5]), drc=cells[6], netlist=cells[7])
    return out


def main():
    table = read_board_table()
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    os.makedirs(os.path.join(OUT, 'pdf'))
    data = {'variants': {}, 'cases': {}}
    total = 0

    for pdf in ('detbmx-modular-complete.pdf', 'detbmx-modular-schematics.pdf', 'detbmx-raw-complete.pdf', 'detbmx-raw-schematics.pdf'):
        shutil.copy(os.path.join(HW, pdf), os.path.join(OUT, 'pdf', pdf))

    for v in VARIANTS:
        boards = []
        for bid, meta in table[v].items():
            src = os.path.join(HW, v, bid)
            dst = os.path.join(OUT, v, bid)
            os.makedirs(dst)
            files = {}
            for key, (pat, width) in PICTURES.items():
                webp(os.path.join(src, pat.format(b=bid)), os.path.join(dst, key + '.webp'), width)
                files[key] = f'{v}/{bid}/{key}.webp'
            size = pdf_to_webp(os.path.join(src, f'{bid}-schematic.pdf'), os.path.join(dst, 'schematic.webp'), 2600)
            files['schematic'] = f'{v}/{bid}/schematic.webp'
            shutil.copy(os.path.join(src, f'{bid}-schematic.pdf'), os.path.join(dst, 'schematic.pdf'))
            shutil.copy(os.path.join(src, f'{bid}-pcb-layers.pdf'), os.path.join(dst, 'layers.pdf'))
            files['schematic_pdf'] = f'{v}/{bid}/schematic.pdf'
            files['layers_pdf'] = f'{v}/{bid}/layers.pdf'
            # the files for JLCPCB: made by hardware/tools/make_fab.py
            fab_src = os.path.join(HW, 'fabrication', v, bid)
            order_file = os.path.join(fab_src, f'{bid}-order.json')
            if not os.path.isfile(order_file):
                sys.exit(f'no fabrication files for {v}/{bid}: run hardware/tools/make_fab.py first')
            order = json.load(open(order_file))
            for key, fn in (('fab_zip', order['zip']), ('fab_parts', f'{bid}-parts.csv'), ('fab_checks', f'{bid}-checks.txt')):
                shutil.copy(os.path.join(fab_src, fn), os.path.join(dst, fn))
                files[key] = f'{v}/{bid}/{fn}'
            fab = dict(finish='enig' if order['finish'] == 'ENIG' else 'hasl', pitch=order['pitch_mm'], layers=order['layers'],
                       thickness=order['thickness_mm'], zip_kb=order['zip_bytes'] // 1024, warnings=len(order['check']['warnings']),
                       holes=order['holes'])
            boards.append(dict(id=bid, **meta, files=files, fab=fab))
        data['variants'][v] = dict(
            boards=boards,
            docs=[dict(kind='complete', file=f'pdf/detbmx-{v}-complete.pdf',
                       kb=os.path.getsize(os.path.join(OUT, 'pdf', f'detbmx-{v}-complete.pdf')) // 1024),
                  dict(kind='schematics', file=f'pdf/detbmx-{v}-schematics.pdf',
                       kb=os.path.getsize(os.path.join(OUT, 'pdf', f'detbmx-{v}-schematics.pdf')) // 1024)])
        data['cases'][v] = []
        for dev in DEVICES:
            cdir = os.path.join(ENC, v, dev)
            if not os.path.isfile(os.path.join(cdir, 'case.json')):
                print(f'no case for {v}/{dev}: run hardware/enclosure/build.py first', file=sys.stderr)
                continue
            info = json.load(open(os.path.join(cdir, 'case.json')))
            dst = os.path.join(OUT, 'cases', v, dev)
            os.makedirs(dst)
            names = sorted({p['file'] for p in info['parts']})
            for n in names:
                shutil.copy(os.path.join(cdir, n), os.path.join(dst, n))
            # the STEP files are big: they stay in the repository, the page links to them there
            info['step'] = [n[:-4] + '.step' for n in names]
            info['stl_kb'] = {n: os.path.getsize(os.path.join(dst, n)) // 1024 for n in names}
            json.dump(info, open(os.path.join(dst, 'case.json'), 'w'), separators=(',', ':'))
            data['cases'][v].append(dev)

    json.dump(data, open(os.path.join(OUT, 'hardware.json'), 'w'), indent=1)
    for dp, dn, fn in os.walk(OUT):
        total += sum(os.path.getsize(os.path.join(dp, f)) for f in fn)
    print(f'docs/hardware: {sum(len(v) for v in data["cases"].values())} cases, '
          f'{sum(len(v["boards"]) for v in data["variants"].values())} boards, {total / 1e6:.1f} MB')


if __name__ == '__main__':
    main()
