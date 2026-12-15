"""Usage: drc.py board.kicad_pcb  -> prints a summary of KiCad's design rule check (run through the Python API)."""
import sys, re, collections
import pcbnew

def run(path, report=None):
    board = pcbnew.LoadBoard(path)
    report = report or path.replace('.kicad_pcb', '-drc.rpt')
    pcbnew.WriteDRCReport(board, report, pcbnew.EDA_UNITS_MILLIMETRES, True)
    txt = open(report).read()
    sections = re.split(r'\*\* (.*?) \*\*', txt)
    out = {}
    # each violation starts with "[type]: description"
    viol = re.findall(r'^\[(\w+)\]: (.*)$', txt, re.M)
    c = collections.Counter(v[0] for v in viol)
    return dict(c), viol, txt

if __name__ == '__main__':
    c, viol, txt = run(sys.argv[1])
    print('DRC:', dict(c) if c else 'clean')
    shown = collections.Counter()
    for t, d in viol:
        if shown[t] < int(sys.argv[2]) if len(sys.argv) > 2 else 4:
            print(' ', t, d[:110]); shown[t] += 1
