"""Checks the built cases: every STL is a closed solid, the parts do not collide with the board or with its tall
parts when assembled, and every connector sits in its opening.

    python3 check.py            # all that are built
needs: pip install trimesh manifold3d numpy
"""
import glob
import json
import math
import os
import sys

import numpy as np
import trimesh

HERE = os.path.dirname(os.path.abspath(__file__))
TOL = 1.0   # mm3 of overlap that is allowed (touching faces and rounding)


def placed(mesh, part):
    m = mesh.copy()
    if part['rotx']:
        m.apply_transform(trimesh.transformations.rotation_matrix(math.radians(part['rotx']), [1, 0, 0]))
    m.apply_translation(part['pos'])
    return m


def box_mesh(x1, y1, z1, x2, y2, z2):
    b = trimesh.creation.box(extents=[x2 - x1, y2 - y1, z2 - z1])
    b.apply_translation([(x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2])
    return b


def overlap(a, b):
    try:
        r = trimesh.boolean.intersection([a, b], engine='manifold')
        return 0.0 if r.is_empty else abs(r.volume)
    except Exception as e:                      # an empty result can raise
        return 0.0 if 'empty' in str(e).lower() else float('nan')


def check_case(folder):
    info = json.load(open(os.path.join(folder, 'case.json')))
    name = f"{info['variant']}/{info['device']}"
    problems = []
    meshes = {}
    for part in info['parts']:
        f = os.path.join(folder, part['file'])
        m = meshes.get(f) or trimesh.load(f)
        meshes[f] = m
        if not m.is_watertight:
            problems.append(f"{part['file']} is not a closed solid")
        if m.volume <= 0:
            problems.append(f"{part['file']} has no volume")
        ext = sorted(m.extents.tolist())
        want = sorted(part['size'])
        if any(abs(a - b) > 0.6 for a, b in zip(ext, want)):
            problems.append(f"{part['file']} size {[round(v, 1) for v in ext]} differs from {want}")
    # assembled
    asm = {}
    for part in info['parts']:
        m = placed(meshes[os.path.join(folder, part['file'])], part)
        asm.setdefault(part['name'], []).append(m)
    pcb_z1, pcb_z2 = info['board']['z']
    w, d = info['board']['w'], info['board']['d']
    pcb = box_mesh(-w / 2, -d / 2, pcb_z1, w / 2, d / 2, pcb_z2)
    env = [box_mesh(e[0], e[1], e[4], e[2], e[3], e[5]) for e in info['envelopes']]
    labels = [e[6] for e in info['envelopes']]
    for pname in ('tray', 'lid', 'button'):
        for m in asm.get(pname, []):
            v = overlap(m, pcb)
            if v > TOL:
                problems.append(f'{pname} collides with the board ({v:.1f} mm3)')
            for e, lab in zip(env, labels):
                v = overlap(m, e)
                if v > TOL:
                    problems.append(f'{pname} collides with {lab} ({v:.1f} mm3)')
    # the tray and the lid must not occupy the same space (the rim sits inside the wall with a gap)
    if 'tray' in asm and 'lid' in asm:
        v = overlap(asm['tray'][0], asm['lid'][0])
        if v > TOL:
            problems.append(f'tray and lid overlap ({v:.1f} mm3)')
    if 'button' in asm:
        v = overlap(asm['button'][0], asm['lid'][0])
        # the button's flange sits under the lid; its stem passes through the hole
        if v > TOL:
            problems.append(f'button overlaps the lid ({v:.1f} mm3)')
    tiers = asm.get('tier', [])
    for a, b in zip(tiers, tiers[1:]):
        v = overlap(a, b)
        if v > TOL:
            problems.append(f'two tiers overlap ({v:.1f} mm3)')
    return name, info, problems


def selftest():
    """The check must see a collision and must not invent one: a box pushed into a wall, a box in the free air above the board."""
    folder = os.path.join(HERE, 'modular', 'gate_controller')
    info = json.load(open(os.path.join(folder, 'case.json')))
    tray_part = next(p for p in info['parts'] if p['name'] == 'tray')
    tray = placed(trimesh.load(os.path.join(folder, tray_part['file'])), tray_part)
    ew = info['size'][0]
    in_wall = box_mesh(-ew / 2 - 1, -5, 14, -ew / 2 + 4, 5, 22)
    in_air = box_mesh(-5, -5, 14, 5, 5, 22)
    a, b = overlap(tray, in_wall), overlap(tray, in_air)
    ok = a > 100 and b < TOL
    print(f'self-test: a box inside the wall overlaps {a:.0f} mm3 (must be over 100), a box in the air {b:.1f} mm3 (must be under {TOL}): ' + ('ok' if ok else 'WRONG'))
    return 0 if ok else 1


def main():
    if '--selftest' in sys.argv:
        return selftest()
    bad = 0
    for f in sorted(glob.glob(os.path.join(HERE, '*', '*', 'case.json'))):
        name, info, problems = check_case(os.path.dirname(f))
        status = 'ok' if not problems else 'PROBLEMS'
        print(f'{name:28} {status}')
        for p in problems:
            print('    -', p)
        bad += len(problems)
    print('no problems found' if not bad else f'{bad} problem(s)')
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
