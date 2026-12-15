"""Minimal VRML 2.0 reader for KiCad component models: returns triangles with a colour per triangle (mm units)."""
import re, gzip, os, pickle, hashlib
import numpy as np

TOK = re.compile(r'"[^"]*"|[{}\[\],]|[^\s{}\[\],]+')

def _tokens(text):
    text = re.sub(r'#[^\n]*', '', text)
    return TOK.findall(text)

class _P:
    def __init__(self, toks):
        self.t, self.i, self.defs = toks, 0, {}
    def peek(self):
        return self.t[self.i] if self.i < len(self.t) else None
    def next(self):
        v = self.t[self.i]; self.i += 1; return v

def _parse_value(p):
    tk = p.peek()
    if tk == '[':
        p.next(); out = []
        while p.peek() != ']':
            if p.peek() == ',':
                p.next(); continue
            out.append(_parse_value(p))
        p.next()
        return out
    if tk in ('DEF', 'USE') or (tk and re.match(r'^[A-Za-z_]', tk) and tk not in ('TRUE', 'FALSE', 'NULL')):
        return _parse_node(p)
    p.next()
    if tk in ('TRUE', 'FALSE'):
        return tk == 'TRUE'
    if tk == 'NULL':
        return None
    try:
        return float(tk)
    except ValueError:
        return tk.strip('"')

def _parse_node(p):
    tk = p.next()
    name = None
    if tk == 'DEF':
        name = p.next(); tk = p.next()
    elif tk == 'USE':
        return p.defs[p.next()]
    node = {'type': tk, 'f': {}}
    if p.peek() != '{':
        return node
    p.next()
    while p.peek() != '}':
        key = p.next()
        # a field is followed by a value which may be several numbers
        vals = []
        while True:
            q = p.peek()
            if q == '}' or q is None:
                break
            if q == ',':
                p.next(); continue
            # next field name?  (an identifier followed by something that is not '{' and we already have a value)
            if vals and re.match(r'^[A-Za-z_]', q) and q not in ('TRUE', 'FALSE', 'NULL', 'DEF', 'USE') and p.t[p.i + 1:p.i + 2] != ['{']:
                break
            vals.append(_parse_value(p))
            if isinstance(vals[-1], (list, dict)) or isinstance(vals[-1], bool) or (isinstance(vals[-1], str)):
                break
        node['f'][key] = vals[0] if len(vals) == 1 else vals
    p.next()
    if name:
        p.defs[name] = node
    return node

def _nums(v):
    out = []
    def walk(x):
        if isinstance(x, list):
            for y in x: walk(y)
        elif isinstance(x, float):
            out.append(x)
    walk(v)
    return out

def _rot(axis, ang):
    x, y, z = axis
    n = np.sqrt(x * x + y * y + z * z) or 1.0
    x, y, z = x / n, y / n, z / n
    c, s = np.cos(ang), np.sin(ang)
    return np.array([[c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s],
                     [y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s],
                     [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)]])

def _walk(node, M, T, S, out):
    if not isinstance(node, dict):
        return
    t = node['type']
    f = node['f']
    if t in ('Transform', 'Group'):
        M2, T2 = M, T
        if t == 'Transform':
            sc = _nums(f.get('scale', [1, 1, 1])) or [1, 1, 1]
            tr = _nums(f.get('translation', [0, 0, 0])) or [0, 0, 0]
            ro = _nums(f.get('rotation', [0, 0, 1, 0])) or [0, 0, 1, 0]
            R = _rot(ro[:3], ro[3])
            L = R @ np.diag(sc)
            M2 = M @ L
            T2 = M @ np.array(tr) + T
        ch = f.get('children', [])
        for c in (ch if isinstance(ch, list) else [ch]):
            _walk(c, M2, T2, S, out)
    elif t == 'Shape':
        app = f.get('appearance')
        col = (0.6, 0.6, 0.6)
        if isinstance(app, dict):
            mat = app['f'].get('material')
            if isinstance(mat, dict):
                d = _nums(mat['f'].get('diffuseColor', []))
                if len(d) >= 3:
                    col = tuple(d[:3])
        geo = f.get('geometry')
        if isinstance(geo, dict) and geo['type'] == 'IndexedFaceSet':
            pts = np.array(_nums(geo['f']['coord']['f']['point']), float).reshape(-1, 3)
            idx = [int(v) for v in _nums(geo['f'].get('coordIndex', []))]
            face = []
            for v in idx:
                if v < 0:
                    for k in range(1, len(face) - 1):
                        out.append((face[0], face[k], face[k + 1], col))
                    face = []
                else:
                    face.append(v)
            if out is not None:
                pass
            # attach point transform
            P = (pts @ M.T + T) * S
            start = len(out) - sum(1 for _ in [])  # placeholder (kept simple below)
            # replace indices by coordinates
            new = []
            while out and isinstance(out[-1][0], int):
                a, b, c, cl = out.pop()
                new.append((P[a], P[b], P[c], cl))
            out.extend(reversed(new))

def load(path, scale=2.54):
    """Triangles (N,3,3) in mm and colours (N,3). KiCad wrl units are 1/10 inch, hence scale 2.54."""
    cdir = os.environ.get('VRML_CACHE', '/tmp/vrml_cache')
    os.makedirs(cdir, exist_ok=True)
    cache = os.path.join(cdir, hashlib.md5(os.path.abspath(path).encode()).hexdigest() + f'_{scale}.npz')
    if os.path.exists(cache) and os.path.getmtime(cache) >= os.path.getmtime(path):
        z = np.load(cache)
        return z['tri'], z['col']
    raw = open(path, 'rb').read()
    if raw[:2] == b'\x1f\x8b':
        raw = gzip.decompress(raw)
    toks = _tokens(raw.decode('latin-1'))
    p = _P(toks)
    out = []
    while p.i < len(toks):
        tk = p.peek()
        if tk in ('Shape', 'Transform', 'Group', 'DEF'):
            node = _parse_node(p)
            _walk(node, np.eye(3), np.zeros(3), scale, out)
        else:
            p.next()
    if not out:
        return np.zeros((0, 3, 3)), np.zeros((0, 3))
    tri = np.array([[a, b, c] for a, b, c, _ in out], float)
    col = np.array([cl for *_, cl in out], float)
    try:
        np.savez(cache, tri=tri, col=col)
    except OSError:
        pass
    return tri, col
