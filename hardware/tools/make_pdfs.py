"""Builds detbmx-<variant>-complete.pdf: for every board its schematic, 2D PCB views and 3D views, readable without any app."""
import os, subprocess, tempfile
from PIL import Image, ImageDraw, ImageFont
HW = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
ORDER = ['detbmx-gate', 'detbmx-light', 'detbmx-light-ring', 'detbmx-display', 'detbmx-checkpoint']
VIEWS = [('pcb-top', '2D PCB, top (F.Cu, silkscreen)'), ('pcb-bottom', '2D PCB, bottom'), ('3d-iso', '3D view'), ('3d-top', '3D view, top'), ('3d-bottom', '3D view, bottom')]
def font(n):
    for f in ('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',):
        if os.path.exists(f): return ImageFont.truetype(f, n)
    return ImageFont.load_default()
tmp = tempfile.mkdtemp()
for variant in ('modular', 'raw'):
    parts = []
    for n in ORDER:
        d = f'{HW}/{variant}/{n}'
        if not os.path.isdir(d): continue
        if os.path.exists(f'{d}/{n}-schematic.pdf'): parts.append(f'{d}/{n}-schematic.pdf')
        for key, label in VIEWS:
            p = f'{d}/{n}-{key}.png'
            if not os.path.exists(p): continue
            im = Image.open(p).convert('RGB')
            w = 2000; im = im.resize((w, int(im.height * w / im.width)))
            page = Image.new('RGB', (w, im.height + 110), 'white')
            page.paste(im, (0, 110))
            ImageDraw.Draw(page).text((30, 25), f'DetBMX {variant} - {n} - {label}', fill='black', font=font(48))
            out = f'{tmp}/{variant}-{n}-{key}.pdf'
            page.save(out, 'PDF', resolution=150, quality=85)
            parts.append(out)
    subprocess.run(['pdfunite'] + parts + [f'{HW}/detbmx-{variant}-complete.pdf'], check=True)
    print(variant, len(parts), 'parts')
