"""Shared helpers: s-expression reader/writer, KiCad symbol access, custom symbols."""
import os, re, uuid

KICAD_SYM = os.environ.get('KICAD7_SYMBOL_DIR', '/usr/share/kicad/symbols')
KICAD_FP = os.environ.get('KICAD7_FOOTPRINT_DIR', '/usr/share/kicad/footprints')
HERE = os.path.dirname(os.path.abspath(__file__))
LIBDIR = os.path.join(HERE, '..', 'lib')

# ------------------------------------------------------------------ s-expressions
class Str(str):
    """A quoted string."""

def parse(text):
    pos, n = 0, len(text)
    stack, cur = [], []
    while pos < n:
        c = text[pos]
        if c in ' \t\r\n':
            pos += 1
        elif c == '(':
            stack.append(cur); cur = []; pos += 1
        elif c == ')':
            done = cur; cur = stack.pop(); cur.append(done); pos += 1
        elif c == '"':
            j = pos + 1; buf = []
            while text[j] != '"':
                if text[j] == '\\':
                    j += 1
                buf.append(text[j]); j += 1
            cur.append(Str(''.join(buf))); pos = j + 1
        else:
            j = pos
            while j < n and text[j] not in ' \t\r\n()':
                j += 1
            cur.append(text[pos:j]); pos = j
    return cur[0] if len(cur) == 1 else cur

def dump(x):
    if isinstance(x, list):
        return '(' + ' '.join(dump(i) for i in x) + ')'
    if isinstance(x, Str):
        return '"' + x.replace('\\', '\\\\').replace('"', '\\"') + '"'
    return str(x)

def find(node, key):
    return [c for c in node if isinstance(c, list) and c and c[0] == key]

def prop(node, name):
    for c in find(node, 'property'):
        if c[1] == name:
            return str(c[2])
    return None

def setprop(node, name, value):
    for c in find(node, 'property'):
        if c[1] == name:
            c[2] = Str(value); return
    node.append(['property', Str(name), Str(value), ['at', '0', '0', '0'], ['effects', ['font', ['size', '1.27', '1.27']], 'hide']])

# ------------------------------------------------------------------ symbols
class Pin:
    def __init__(self, number, name, typ, x, y, angle, hidden, unit):
        self.number, self.name, self.typ = number, name, typ
        self.x, self.y, self.angle, self.hidden, self.unit = x, y, angle, hidden, unit

_libs = {}
CUSTOM = {}          # name -> s-expression tree of a custom symbol (lib "detbmx")

def _lib(libname):
    if libname not in _libs:
        tree = parse(open(f'{KICAD_SYM}/{libname}.kicad_sym').read())
        _libs[libname] = {c[1]: c for c in tree if isinstance(c, list) and c[0] == 'symbol'}
    return _libs[libname]

def symbol_tree(lib_id):
    """Flattened symbol (extends resolved), named by its short name."""
    lib, name = lib_id.split(':')
    if lib == 'detbmx':
        return CUSTOM[name]
    syms = _lib(lib)
    s = syms[name]
    ext = find(s, 'extends')
    if not ext:
        return s
    base = syms[ext[0][1]]
    out = parse(dump(base))                       # deep copy
    out[1] = Str(name)
    bn = str(ext[0][1])
    def rename(n):
        for i, c in enumerate(n):
            if isinstance(c, list):
                if c and c[0] == 'symbol' and str(c[1]).startswith(bn + '_'):
                    c[1] = Str(name + str(c[1])[len(bn):])
                rename(c)
    rename(out)
    for p in find(s, 'property'):
        setprop(out, str(p[1]), str(p[2]))
    return out

def pins_of(tree):
    pins = []
    for sub in find(tree, 'symbol'):
        m = re.match(r'.*_(\d+)_(\d+)$', str(sub[1]))
        unit = int(m.group(1)) if m else 0
        for p in find(sub, 'pin'):
            at = find(p, 'at')[0]
            name = find(p, 'name')[0][1]
            num = find(p, 'number')[0][1]
            hidden = 'hide' in p or any(isinstance(c, list) and c[0] == 'hide' for c in p)
            pins.append(Pin(str(num), str(name), str(p[1]), float(at[1]), float(at[2]), int(float(at[3])), hidden, unit))
    for p in find(tree, 'pin'):                      # pins directly in the top symbol (rare)
        at = find(p, 'at')[0]
        pins.append(Pin(str(find(p, 'number')[0][1]), str(find(p, 'name')[0][1]), str(p[1]), float(at[1]), float(at[2]),
                        int(float(at[3])), False, 0))
    return pins

# ------------------------------------------------------------------ custom (box) symbols
F = lambda v: ('%.4f' % v).rstrip('0').rstrip('.')

def box_symbol(name, ref, left, right, top=(), bottom=(), width=None, pitch=2.54, desc='', fp=''):
    """Rectangle symbol. Each list holds (number, name, type) or None (gap); a number may be a list
    of numbers: the extra ones are drawn stacked under the first (for modules with many GND pads)."""
    rows = max(len(left), len(right), 1)
    cols = max(len(top), len(bottom))
    if width is None:
        width = max(10.16, round((max(len(top), len(bottom)) * pitch + 5.08) / 2.54) * 2.54)
    hw = width / 2
    htop = (rows - 1) * pitch / 2 + pitch
    body_h = rows * pitch if rows > 1 else 2 * pitch
    y0 = round(((rows - 1) * pitch / 2) / 1.27) * 1.27   # y of first row
    ytop = y0 + pitch
    ybot = y0 - (rows - 1) * pitch - pitch
    s = [Str('symbol'.encode().decode())]
    lines = [f'(symbol "{name}" (pin_names (offset 1.016)) (in_bom yes) (on_board yes)',
             f'(property "Reference" "{ref}" (at 0 {F(ytop + 2.54)} 0) (effects (font (size 1.27 1.27))))',
             f'(property "Value" "{name}" (at 0 {F(ybot - 2.54)} 0) (effects (font (size 1.27 1.27))))',
             f'(property "Footprint" "{fp}" (at 0 0 0) (effects (font (size 1.27 1.27)) hide))',
             f'(property "Datasheet" "~" (at 0 0 0) (effects (font (size 1.27 1.27)) hide))',
             f'(property "Description" "{desc}" (at 0 0 0) (effects (font (size 1.27 1.27)) hide))',
             f'(symbol "{name}_1_1"',
             f'(rectangle (start {F(-hw)} {F(ytop)}) (end {F(hw)} {F(ybot)}) (stroke (width 0.254) (type default)) (fill (type background)))']
    def pin(nums, pname, typ, x, y, ang, length=2.54):
        first = nums[0] if isinstance(nums, (list, tuple)) else nums
        extra = list(nums[1:]) if isinstance(nums, (list, tuple)) else []
        lines.append(f'(pin {typ} line (at {F(x)} {F(y)} {ang}) (length {F(length)}) '
                     f'(name "{pname}" (effects (font (size 1.27 1.27)))) (number "{first}" (effects (font (size 1.27 1.27)))))')
        for e in extra:
            lines.append(f'(pin {typ} line (at {F(x)} {F(y)} {ang}) (length {F(length)}) hide '
                         f'(name "{pname}" (effects (font (size 1.27 1.27)))) (number "{e}" (effects (font (size 1.27 1.27)))))')
    for i, p in enumerate(left):
        if p: pin(p[0], p[1], p[2], -hw - 2.54, y0 - i * pitch, 0)
    for i, p in enumerate(right):
        if p: pin(p[0], p[1], p[2], hw + 2.54, y0 - i * pitch, 180)
    x0 = -((len(top) - 1) * pitch) / 2 if top else 0
    for i, p in enumerate(top):
        if p: pin(p[0], p[1], p[2], round((x0 + i * pitch) / 1.27) * 1.27, ytop + 2.54, 270)
    x0 = -((len(bottom) - 1) * pitch) / 2 if bottom else 0
    for i, p in enumerate(bottom):
        if p: pin(p[0], p[1], p[2], round((x0 + i * pitch) / 1.27) * 1.27, ybot - 2.54, 90)
    lines.append('))')
    return parse('\n'.join(lines))

def custom(name, tree):
    CUSTOM[name] = tree

def custom_lib_text():
    return '(kicad_symbol_lib (version 20220914) (generator hwgen)\n' + '\n'.join(dump(t) for t in CUSTOM.values()) + '\n)\n'

def uid(seed):
    """Stable uuid from a string, so schematic and board can share it."""
    return str(uuid.uuid5(uuid.NAMESPACE_URL, 'detbmx/' + seed))
