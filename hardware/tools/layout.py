"""Placement helpers used by the board designs."""
import place

_geo = {}

def geo(fp):
    if fp not in _geo:
        import pcbgen
        _geo[fp] = pcbgen.local_geometry(fp)[0]
    return _geo[fp]

ROT = {'bottom': 0, 'right': 90, 'top': 180, 'left': 270}

def edge(b, ref, side, t, ov=0.0, rot=None):
    """Put a part on a board edge with its front (+y at rotation 0) flush to the edge (ov mm beyond it).
    rot overrides the rotation (the ESP32 module has its antenna at -y, so it uses the opposite one)."""
    part = b.parts[ref]
    rot = ROT[side] if rot is None else rot
    info = place.PInfo(ref, geo(part.fp), {})
    r = info.rect(0, 0, rot)
    W, H = b.size
    cx, cy = (r[0] + r[2]) / 2, (r[1] + r[3]) / 2
    if side == 'bottom': x, y = t - cx, H + ov - r[3]
    elif side == 'top': x, y = t - cx, -ov - r[1]
    elif side == 'left': x, y = -ov - r[0], t - cy
    else: x, y = W + ov - r[2], t - cy
    b.fix(ref, round(x, 2), round(y, 2), rot)
    return round(x, 2), round(y, 2), rot

def find(b, value, prefix=None):
    for ref, p in b.parts.items():
        if str(p.value) == value and (prefix is None or ref.startswith(prefix)):
            return ref
    raise KeyError(value)

def corners(b, inset=4.0, dia=3.2):
    W, H = b.size
    b.holes = [(inset, inset, dia), (W - inset, inset, dia), (inset, H - inset, dia), (W - inset, H - inset, dia)]

def module_edge(b, ref, side, t):
    """ESP32-C3-MINI-1: antenna at -y at rotation 0, so it points out of the board on the given side."""
    return edge(b, ref, side, t, rot={'top': 0, 'right': 270, 'bottom': 180, 'left': 90}[side])
