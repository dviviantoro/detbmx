"""Usage: verify.py <variant> <board> <dir>   dir holds <board>.kicad_sch and <board>.kicad_pcb.
Checks (1) the schematic netlist exported by kicad-cli against the board model, (2) the PCB's pad nets against the model."""
import sys, os, re, subprocess, tempfile
import hwlib

def parse_netlist(path):
    t = hwlib.parse(open(path).read())
    nets = {}
    def walk(n):
        if isinstance(n, list) and n and n[0] == 'nets':
            for net in n[1:]:
                if isinstance(net, list) and net[0] == 'net':
                    name = None; nodes = set()
                    for c in net[1:]:
                        if c[0] == 'name': name = str(c[1])
                        if c[0] == 'node':
                            ref = pin = None
                            for q in c[1:]:
                                if q[0] == 'ref': ref = str(q[1])
                                if q[0] == 'pin': pin = str(q[1])
                            nodes.add((ref, pin))
                    nets[name.lstrip('/')] = nodes
        elif isinstance(n, list):
            for c in n: walk(c)
    walk(t)
    return nets

def model_nets(b):
    return {n: {(r, p) for r, p in pins} for n, pins in b.nets().items()}

def compare(a, b, label):
    bad = []
    names = {k for k in a if not k.startswith('unconnected')} | {k for k in b if not k.startswith('unconnected')}
    for n in sorted(names):
        x, y = a.get(n, set()), b.get(n, set())
        if x != y:
            bad.append(f'{label}: net {n}: only in model {sorted(x - y)[:4]}, only in other {sorted(y - x)[:4]}')
    return bad

def pcb_nets(path):
    import pcbnew
    board = pcbnew.LoadBoard(path)
    nets = {}
    for fp in board.GetFootprints():
        for pad in fp.Pads():
            n = pad.GetNetname()
            if n:
                nets.setdefault(n.lstrip('/'), set()).add((fp.GetReference(), pad.GetNumber()))
    return nets

def run(variant, name, d, kc='kicad-cli'):
    if variant == 'raw':
        import design_raw as dd
    else:
        import design_modular as dd
    b = dd.BOARDS[name]()
    out = []
    with tempfile.TemporaryDirectory() as tmp:
        nl = os.path.join(tmp, 'n.net')
        subprocess.run([kc, 'sch', 'export', 'netlist', '--format', 'kicadsexpr', '-o', nl, f'{d}/{name}.kicad_sch'], check=True, capture_output=True)
        sch = parse_netlist(nl)
    model = model_nets(b)
    out += compare(model, sch, 'schematic')
    pc = f'{d}/{name}.kicad_pcb'
    if os.path.exists(pc):
        # holes and other parts without a model entry are not compared
        out += compare({k: v for k, v in model.items()}, {k: v for k, v in pcb_nets(pc).items() if not k.startswith('unconnected')}, 'pcb')
    return out, len(model), sum(len(v) for v in model.values())

if __name__ == '__main__':
    variant, name, d = sys.argv[1:4]
    bad, n, p = run(variant, name, d, os.environ.get('KICAD_CLI', 'kicad-cli'))
    print(f'{variant}/{name}: {n} nets, {p} pins compared;', 'OK' if not bad else f'{len(bad)} differences')
    for l in bad[:20]:
        print('  ', l)
