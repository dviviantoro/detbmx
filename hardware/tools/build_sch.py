"""Usage: build_sch.py <variant> <board|all> <outdir>"""
import sys, os, subprocess, re
import hwlib, schem
variant, which, out = sys.argv[1:4]
if variant == 'raw':
    import design_raw as d
else:
    import design_modular as d
names = list(d.BOARDS) if which == 'all' else [which]
for n in names:
    b = d.BOARDS[n]()
    bad = b.check()
    if bad: print('MODEL PROBLEMS', n, *bad, sep='\n  ')
    s = schem.write_project(b, f'{out}/{variant}/{n}')
    print(n, len(b.parts), 'parts', len(b.nets()), 'nets', s.paper)
os.makedirs(f'{out}/lib', exist_ok=True)
open(f'{out}/lib/detbmx.kicad_sym', 'w').write(hwlib.custom_lib_text())
