"""Usage: finalize.py <variant> <board> <src_dir> [--no3d]
Copies the generated KiCad project from src_dir into hardware/<variant>/<board>/ and makes the review files:
DRC report, netlist check, schematic PDF, 2D board images (top and bottom) and 3D renders."""
import sys, os, shutil, subprocess, json
import drc, verify, render3d

HW = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
KC = os.environ.get('KICAD_CLI', 'kicad-cli')

def sh(*a):
    return subprocess.run(list(a), check=True, capture_output=True)

def run(variant, name, src, do3d=True, log=print):
    dst = f'{HW}/{variant}/{name}'
    os.makedirs(dst, exist_ok=True)
    for ext in ('.kicad_pcb', '.kicad_sch', '.kicad_pro'):
        shutil.copy(f'{src}/{name}{ext}', f'{dst}/{name}{ext}')
    for f in ('sym-lib-table', 'fp-lib-table'):
        shutil.copy(f'{src}/{f}', f'{dst}/{f}')
    pcb, sch = f'{dst}/{name}.kicad_pcb', f'{dst}/{name}.kicad_sch'
    summary = {}
    # design rule check through pcbnew (kicad-cli 7 has no DRC command)
    counts, viol, txt = drc.run(pcb, f'{dst}/{name}-drc.rpt')
    unc = txt.count('[unconnected_items]')
    summary['drc'] = counts
    # netlist comparison with the board model
    bad, n, p = verify.run(variant, name, dst, KC)
    summary['netcheck'] = {'nets': n, 'pins': p, 'differences': len(bad)}
    # schematic pdf
    sh(KC, 'sch', 'export', 'pdf', '-o', f'{dst}/{name}-schematic.pdf', sch)
    # 2D: top and bottom, copper + silk + outline
    for side, layers in (('top', 'F.Cu,F.SilkS,Edge.Cuts,Via,F.Fab'), ('bottom', 'B.Cu,B.SilkS,Edge.Cuts,Via,B.Fab')):
        svg = f'{dst}/{name}-pcb-{side}.svg'
        args = [KC, 'pcb', 'export', 'svg', '--layers', layers, '--page-size-mode', '2', '--exclude-drawing-sheet']
        if side == 'bottom':
            args.append('--mirror')
        sh(*args, '-o', svg, pcb)
        sh('rsvg-convert', '-w', '2400', svg, '-o', f'{dst}/{name}-pcb-{side}.png')
        os.remove(svg)
    # both copper layers in one picture (what the router did)
    svg = f'{dst}/{name}-pcb-copper.svg'
    sh(KC, 'pcb', 'export', 'svg', '--layers', 'F.Cu,B.Cu,Edge.Cuts,Via', '--page-size-mode', '2', '--exclude-drawing-sheet', '-o', svg, pcb)
    sh('rsvg-convert', '-w', '2400', svg, '-o', f'{dst}/{name}-pcb-copper.png')
    os.remove(svg)
    sh(KC, 'pcb', 'export', 'pdf', '--layers', 'F.Cu,B.Cu,F.SilkS,B.SilkS,Edge.Cuts', '--black-and-white', '-o', f'{dst}/{name}-pcb-layers.pdf', pcb)
    if do3d:
        render3d.render(pcb, f'{dst}/{name}-3d', views=('top', 'iso', 'bottom'), log=lambda *_: None)
    json.dump(summary, open(f'{dst}/.summary.json', 'w'))
    log(f'{variant}/{name}: DRC {counts or "clean"} | netlist differences {len(bad)} | files in {dst}')
    return summary

if __name__ == '__main__':
    variant, name, src = sys.argv[1:4]
    run(variant, name, src, do3d='--no3d' not in sys.argv)
