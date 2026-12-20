"""Board model: parts and nets. One definition feeds the schematic, the netlist check and the PCB."""
from collections import OrderedDict, defaultdict
import hwlib

POWER_NETS = {'GND', '+5V', '+3V3', '+BATT'}

class Part:
    def __init__(self, ref, lib_id, value, fp, pins, group, **kw):
        self.ref, self.lib_id, self.value, self.fp, self.group = ref, lib_id, value, fp, group
        self.pins = pins                    # {pin number: net or None}
        self.kw = kw                        # extras: place=(x, y, rot, side), zone=..., near=(...), note=...
        self.uuid = hwlib.uid(f'{ref}')

class Board:
    def __init__(self, name, title, variant, size, layers=2, paper=None):
        self.name, self.title, self.variant, self.size, self.layers = name, title, variant, size, layers
        self.parts = OrderedDict()
        self.groups = OrderedDict()         # group name -> note text
        self.notes = []                     # title block comments
        self.counts = defaultdict(int)
        self.flags = []                     # nets that get a PWR_FLAG
        self.zones = {}                     # zone name -> (x1, y1, x2, y2) placement regions (mm)
        self.holes = []                     # mounting holes (x, y, dia)
        self.keepouts = []                  # (x1, y1, x2, y2, 'all')
        self.outline = None                 # custom outline polygon or None
        self.silk = []                      # (text, x, y, size, side)
        self.planes = {}                    # net -> copper layer name for pours
        self.netclass = {}                  # net -> track width (mm)
        self.netmin = {}                    # net -> narrowest track the router may fall back to (mm); default 0.2
        self.extra = {}
        self.fixed = {}                     # ref -> (x, y, rot[, side])
        self.plane_regions = {}             # net -> rect of its inner plane
        self.round_outline = False

    def find(self, value):
        for ref, p in self.parts.items():
            if str(p.value) == value:
                return ref
        raise KeyError(value)

    def fix(self, ref, x, y, rot=0, side='top'):
        assert ref in self.parts, ref
        self.fixed[ref] = (x, y, rot, side)

    # --- adding parts
    def group(self, name, note=''):
        self.groups[name] = note
        return name

    def add(self, prefix, lib_id, value, fp, pins, group, ref=None, **kw):
        if ref is None:
            self.counts[prefix] += 1
            ref = f'{prefix}{self.counts[prefix]}'
        else:
            n = ''.join(ch for ch in ref if ch.isdigit())
            self.counts[prefix] = max(self.counts[prefix], int(n or 0))
        assert ref not in self.parts, ref
        if group not in self.groups:
            self.groups[group] = ''
        p = Part(ref, lib_id, value, fp, pins, group, **kw)
        self.parts[ref] = p
        return ref

    # shorthands
    def R(self, value, a, b, group, fp='Resistor_SMD:R_0603_1608Metric', **kw):
        return self.add('R', 'Device:R', value, fp, {'1': a, '2': b}, group, **kw)

    def C(self, value, a, b, group, fp='Capacitor_SMD:C_0603_1608Metric', **kw):
        return self.add('C', 'Device:C', value, fp, {'1': a, '2': b}, group, **kw)

    def CP(self, value, a, b, group, fp='Capacitor_SMD:CP_Elec_6.3x7.7', **kw):
        return self.add('C', 'Device:C_Polarized', value, fp, {'1': a, '2': b}, group, **kw)

    # --- derived data
    def nets(self):
        """{net: [(ref, pin)]} using only pins that exist in the symbol; stacked followers copy their leader."""
        out = OrderedDict()
        for part in self.parts.values():
            for pin, net in self.expanded_pins(part).items():
                if net:
                    out.setdefault(net, []).append((part.ref, pin))
        return out

    def expanded_pins(self, part):
        if not hasattr(part, '_exp'):
            tree = hwlib.symbol_tree(part.lib_id)
            sp = hwlib.pins_of(tree)
            pos = {}
            for p in sp:
                pos.setdefault((p.x, p.y), []).append(p)
            exp = dict(part.pins)
            for plist in pos.values():
                lead = next((p for p in plist if not p.hidden), plist[0])
                for p in plist:
                    if p is not lead and lead.number in part.pins and p.number not in part.pins:
                        exp[p.number] = part.pins[lead.number]
            for k in exp:
                assert any(p.number == k for p in sp), f'{part.ref} ({part.lib_id}) has no pin {k}'
            part._exp = exp
        return part._exp

    def check(self):
        bad = []
        for net, pins in self.nets().items():
            if len(pins) < 2 and net not in ('NC',):
                bad.append(f'net {net} has one pin: {pins}')
        return bad
