"""Makes hardware/fabrication/<variant>/<board>/ for every board (or the ones named): the files to upload to JLCPCB.

Usage: make_fab.py [<variant>/<board> ...]

For each board it
  1. audits the board against JLCPCB's limits (jlc.py) and stops if there is an error,
  2. writes the Gerber and drill zip, the parts list and the order sheet (fabout.py),
  3. reads the zip back with a second program (gerbercheck.py, needs `pip install gerbonara`) and compares it with the board.
Environment: KICAD_CLI (path of kicad-cli) and GERBER_PY (a Python that has gerbonara; default: this Python).
"""
import os, sys, subprocess, json
import jlc, fabout

HW = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
BOARDS = [(v, b) for v in ('modular', 'raw') for b in ('detbmx-gate', 'detbmx-light', 'detbmx-light-ring', 'detbmx-display', 'detbmx-checkpoint')
          if os.path.exists(f'{HW}/{v}/{b}/{b}.kicad_pcb')]

def main(only):
    py = os.environ.get('GERBER_PY', sys.executable)
    bad = 0
    for v, b in BOARDS:
        if only and f'{v}/{b}' not in only:
            continue
        pcb = f'{HW}/{v}/{b}/{b}.kicad_pcb'
        out = f'{HW}/fabrication/{v}/{b}'
        errs, warns, info = jlc.check(pcb)
        if errs:
            print(f'{v}/{b}: {len(errs)} errors against the JLCPCB limits, not exporting:')
            for e in errs:
                print('   ', e)
            bad += 1
            continue
        order = fabout.run(v, b, pcb, out)
        r = subprocess.run([py, f'{HW}/tools/gerbercheck.py', f'{out}/{b}-jlcpcb.zip', f'{out}/{b}-order.json'], capture_output=True, text=True)
        report = [f'JLCPCB limits (tools/jlc.py): {len(errs)} errors, {len(warns)} warnings'] + [f'  warning: {w}' for w in warns]
        report += ['', 'Gerber and drill files read back (tools/gerbercheck.py):'] + ['  ' + l for l in r.stdout.splitlines() if l.strip()]
        open(f'{out}/{b}-checks.txt', 'w').write('\n'.join(report) + '\n')
        if r.returncode:
            print(f'{v}/{b}: the Gerber read-back found problems:\n' + r.stdout[-1500:] + r.stderr[-500:])
            bad += 1
    print('done' if not bad else f'{bad} boards failed')
    return 1 if bad else 0

if __name__ == '__main__':
    sys.exit(main(set(sys.argv[1:])))
