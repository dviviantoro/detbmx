"""Usage: build_pcb.py <variant> <board> <outdir> [--noroute] [--seed N] [--iters N]"""
import sys, os, time
import hwlib, schem, pcbgen
args = sys.argv[1:]
variant, name, out = args[0], args[1], args[2]
route = '--noroute' not in args
seed = int(args[args.index('--seed') + 1]) if '--seed' in args else 1
passes = int(args[args.index('--passes') + 1]) if '--passes' in args else 6
iters = int(args[args.index('--iters') + 1]) if '--iters' in args else 60000
if variant == 'raw':
    import design_raw as d
else:
    import design_modular as d
b = d.BOARDS[name]()
outdir = f'{out}/{variant}/{name}'
schem.write_project(b, outdir)
t = time.time()
path, fails, rt = pcbgen.make(b, outdir, seed=seed, iters=iters, route=route, passes=passes)
print('saved', path, f'{time.time() - t:.0f} s', 'unrouted:', fails)
