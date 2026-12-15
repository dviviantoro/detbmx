"""3D-style renders of a KiCad board: layer artwork on the board, the footprints' own 3D models on top.

Usage: render3d.py board.kicad_pcb out_prefix [views]    views: top, iso, isoback, bottom (default: top iso bottom)
Pure Python (pcbnew for the board data, kicad-cli for the layer artwork, PIL + numpy for drawing)."""
import os, sys, math, subprocess, tempfile, re
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
import pcbnew
import vrml

HERE = os.path.dirname(os.path.abspath(__file__))
LIB = os.path.abspath(os.path.join(HERE, '..', 'lib'))
KC = os.environ.get('KICAD_CLI', 'kicad-cli')
THICK = 1.6

def run_texture(pcb, layer, out_png, ppm):
    tmp = out_png[:-4] + '.svg'
    subprocess.run([KC, 'pcb', 'export', 'svg', '--layers', layer, '--black-and-white', '--page-size-mode', '2',
                    '--exclude-drawing-sheet', '-o', tmp, pcb], check=True, capture_output=True)
    head = open(tmp).read(800)
    vb = [float(x) for x in re.search(r'viewBox="([^"]+)"', head).group(1).split()]
    subprocess.run(['rsvg-convert', '-w', str(int(vb[2] * ppm)), tmp, '-o', out_png], check=True)
    return vb

def layer_mask(pcb, layer, workdir, ppm):
    png = os.path.join(workdir, layer.replace('.', '_') + '.png')
    vb = run_texture(pcb, layer, png, ppm)
    im = Image.open(png).convert('RGBA')
    a = np.array(im)[:, :, 3] > 110
    return a, vb

def resolve(path, pcb_dir):
    p = path.replace('${KIPRJMOD}/../../lib', LIB).replace('${KIPRJMOD}', pcb_dir)
    for var in ('${KICAD7_3DMODEL_DIR}', '${KICAD6_3DMODEL_DIR}', '${KICAD8_3DMODEL_DIR}', '${KISYS3DMOD}'):
        p = p.replace(var, os.environ.get('KICAD7_3DMODEL_DIR', '/usr/share/kicad/3dmodels'))
    return p

def board_texture(board, pcb, workdir, side, ppm=16):
    """RGBA artwork of one side of the board, plus its pixel->mm mapping and the outline kind."""
    L = 'F' if side == 'top' else 'B'
    cu, vb = layer_mask(pcb, f'{L}.Cu', workdir, ppm)
    mk, _ = layer_mask(pcb, f'{L}.Mask', workdir, ppm)
    sk, _ = layer_mask(pcb, f'{L}.SilkS', workdir, ppm)
    h, w = cu.shape
    mk = np.array(Image.fromarray((mk * 255).astype(np.uint8)).resize((w, h))) > 127
    sk = np.array(Image.fromarray((sk * 255).astype(np.uint8)).resize((w, h))) > 127
    img = np.zeros((h, w, 4), np.uint8)
    img[:, :] = (16, 84, 52, 255)                      # solder mask over FR4
    cu_cov = cu & ~mk
    img[cu_cov] = (30, 118, 74, 255)                   # copper under the mask
    img[cu & mk] = (214, 186, 120, 255)                # exposed copper (gold)
    img[sk] = (236, 236, 228, 255)                     # silkscreen
    bb = board.GetBoardEdgesBoundingBox()
    x0, y0 = bb.GetX() / 1e6, bb.GetY() / 1e6
    bw, bh = bb.GetWidth() / 1e6, bb.GetHeight() / 1e6
    sx, sy = w / vb[2], h / vb[3]
    im = Image.fromarray(img, 'RGBA')
    d = ImageDraw.Draw(im)
    # outline: circle or rectangle
    circle = None
    for dr in board.GetDrawings():
        if dr.GetLayer() == pcbnew.Edge_Cuts and dr.GetShape() == pcbnew.SHAPE_T_CIRCLE:
            c = dr.GetCenter(); r = dr.GetRadius()
            circle = (c.x / 1e6, c.y / 1e6, r / 1e6)
    mask = Image.new('L', (w, h), 0)
    md = ImageDraw.Draw(mask)
    def px(x, y):          # board mm -> texture px (the svg is the board bbox grown by half an edge line)
        return ((x - x0 + (vb[2] - bw) / 2) * sx, (y - y0 + (vb[3] - bh) / 2) * sy)
    if circle:
        cx, cy, r = circle
        a, b = px(cx - r, cy - r); c, e = px(cx + r, cy + r)
        md.ellipse([a, b, c, e], fill=255)
    else:
        md.rectangle([px(x0, y0), px(x0 + bw, y0 + bh)], fill=255)
    # drilled holes
    def hole(x, y, dia):
        a, b = px(x - dia / 2, y - dia / 2); c, e = px(x + dia / 2, y + dia / 2)
        d.ellipse([a, b, c, e], fill=(24, 24, 24, 255))
        md.ellipse([a, b, c, e], fill=0)
    for fp in board.GetFootprints():
        for pad in fp.Pads():
            if pad.GetAttribute() in (pcbnew.PAD_ATTRIB_PTH, pcbnew.PAD_ATTRIB_NPTH) and pad.GetDrillSizeX() > 0:
                p = pad.GetPosition()
                hole(p.x / 1e6, p.y / 1e6, pad.GetDrillSizeX() / 1e6)
    for t in board.GetTracks():
        if t.Type() == pcbnew.PCB_VIA_T:
            p = t.GetPosition()
            hole(p.x / 1e6, p.y / 1e6, t.GetDrillValue() / 1e6)
    im.putalpha(mask)
    return im, (x0, y0, bw, bh), (vb[2], vb[3], bw, bh), circle

def footprint_triangles(board, pcb_dir, cx, cy):
    """All component triangles in world mm: X right, Y up, Z up (board bottom at z = 0, top at z = 1.6)."""
    tris, cols, sides = [], [], []
    for fp in board.GetFootprints():
        bottom = fp.GetLayer() == pcbnew.B_Cu
        pos = fp.GetPosition()
        px_, py_ = pos.x / 1e6, pos.y / 1e6
        ang = math.radians(fp.GetOrientationDegrees())
        ca, sa = math.cos(ang), math.sin(ang)
        for m in fp.Models():
            if hasattr(m, 'm_Show') and not m.m_Show:
                continue
            path = resolve(m.m_Filename, pcb_dir)
            if not os.path.exists(path):
                continue
            tri, col = vrml.load(path)
            if not len(tri):
                continue
            P = tri.reshape(-1, 3).copy()
            sc = np.array([m.m_Scale.x, m.m_Scale.y, m.m_Scale.z])
            P *= sc
            rx, ry, rz = [math.radians(v) for v in (m.m_Rotation.x, m.m_Rotation.y, m.m_Rotation.z)]
            Rx = np.array([[1, 0, 0], [0, math.cos(rx), -math.sin(rx)], [0, math.sin(rx), math.cos(rx)]])
            Ry = np.array([[math.cos(ry), 0, math.sin(ry)], [0, 1, 0], [-math.sin(ry), 0, math.cos(ry)]])
            Rz = np.array([[math.cos(rz), -math.sin(rz), 0], [math.sin(rz), math.cos(rz), 0], [0, 0, 1]])
            P = P @ (Rz @ Ry @ Rx).T
            P += np.array([m.m_Offset.x, m.m_Offset.y, m.m_Offset.z])
            if bottom:
                P[:, 0] *= -1; P[:, 2] *= -1          # mirrored footprint: x and z flip
            # footprint frame (y up) -> board with the footprint orientation (CCW seen from above)
            X = P[:, 0] * math.cos(ang) - P[:, 1] * math.sin(ang)
            Y = P[:, 0] * math.sin(ang) + P[:, 1] * math.cos(ang)
            Xw = px_ + X - cx
            Yw = -(py_ - cy) + Y
            Z = P[:, 2] + (0.0 if bottom else THICK)
            W = np.stack([Xw, Yw, Z], 1).reshape(-1, 3, 3)
            tris.append(W); cols.append(col); sides.append(np.full(len(W), 1 if bottom else 0))
    if not tris:
        return np.zeros((0, 3, 3)), np.zeros((0, 3)), np.zeros(0, int)
    return subdivide(np.concatenate(tris), np.concatenate(cols), np.concatenate(sides))

def subdivide(T, C, S, maxlen=2.2, limit=900000):
    """Split long triangles so that the painter's sort stays correct for big plates and boxes."""
    while True:
        e = np.stack([np.linalg.norm(T[:, 1] - T[:, 0], axis=1), np.linalg.norm(T[:, 2] - T[:, 1], axis=1),
                      np.linalg.norm(T[:, 0] - T[:, 2], axis=1)], 1)
        big = e.max(1) > maxlen
        if not big.any() or len(T) > limit:
            return T, C, S
        Tb = T[big]; k = e[big].argmax(1); idx = np.arange(len(Tb))
        v0 = Tb[idx, k]; v1 = Tb[idx, (k + 1) % 3]; v2 = Tb[idx, (k + 2) % 3]
        m = (v0 + v1) / 2
        A = np.stack([v0, m, v2], 1); B = np.stack([m, v1, v2], 1)
        T = np.concatenate([T[~big], A, B]); C = np.concatenate([C[~big], C[big], C[big]]); S = np.concatenate([S[~big], S[big], S[big]])

class Cam:
    def __init__(self, target, yaw, pitch, dist, size, ortho_scale=None, fov=32):
        self.size = size
        t = np.array(target, float)
        yaw, pitch = math.radians(yaw), math.radians(pitch)
        d = np.array([math.sin(yaw) * math.cos(pitch), -math.cos(yaw) * math.cos(pitch), math.sin(pitch)])
        self.eye = t + d * dist
        f = (t - self.eye); f /= np.linalg.norm(f)
        r = np.cross(f, [0, 0, 1.0])
        if np.linalg.norm(r) < 1e-6:
            r = np.array([1.0, 0, 0])
        r /= np.linalg.norm(r)
        u = np.cross(r, f)
        self.f, self.r, self.u = f, r, u
        self.ortho = ortho_scale
        self.F = (size[1] / 2) / math.tan(math.radians(fov) / 2)

    def project(self, P):
        rel = P - self.eye
        xc, yc, zc = rel @ self.r, rel @ self.u, rel @ self.f
        if self.ortho:
            sx = self.size[0] / 2 + self.ortho * xc
            sy = self.size[1] / 2 - self.ortho * yc
        else:
            sx = self.size[0] / 2 + self.F * xc / zc
            sy = self.size[1] / 2 - self.F * yc / zc
        return np.stack([sx, sy], -1), zc

def homography(src, dst):
    A, B = [], []
    for (x, y), (u, v) in zip(src, dst):
        A.append([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.append(u)
        A.append([0, 0, 0, x, y, 1, -v * x, -v * y]); B.append(v)
    return np.linalg.solve(np.array(A, float), np.array(B, float))

def render(pcb, out_prefix, views=('top', 'iso', 'bottom'), ppm=16, size=(1800, 1200), log=print):
    pcb = os.path.abspath(pcb)
    pcb_dir = os.path.dirname(pcb)
    board = pcbnew.LoadBoard(pcb)
    bb = board.GetBoardEdgesBoundingBox()
    cx, cy = (bb.GetX() + bb.GetWidth() / 2) / 1e6, (bb.GetY() + bb.GetHeight() / 2) / 1e6
    bw, bh = bb.GetWidth() / 1e6, bb.GetHeight() / 1e6
    work = tempfile.mkdtemp(prefix='r3d_')
    tris, cols, sides = footprint_triangles(board, pcb_dir, cx, cy)
    tex = {}
    outputs = []
    SS = 2
    for view in views:
        side = 'bottom' if view == 'bottom' else 'top'
        if side not in tex:
            tex[side] = board_texture(board, pcb, work, side, ppm)
        im_tex, (x0, y0, bw_, bh_), (vw, vh, _, _), circle = tex[side]
        T, C, S = tris.copy(), cols, sides
        if side == 'bottom':                 # look at the board from below: turn it over about the Y axis
            T[:, :, 0] *= -1
            T[:, :, 2] = THICK - T[:, :, 2]
            S = 1 - S
        W2, H2 = size[0] * SS, size[1] * SS
        diag = math.hypot(bw, bh)
        if view in ('top', 'bottom'):
            sc = min(W2 * 0.94 / bw, H2 * 0.94 / bh)
            cam = Cam((0, 0, THICK), 0, 90, 600, (W2, H2), ortho_scale=sc)
        else:
            yaw = 28 if view == 'iso' else 205
            cam = Cam((0, 0, 0), yaw, 38, diag * 1.45, (W2, H2), fov=30)
        img = Image.new('RGB', (W2, H2), (233, 236, 240))
        dr = ImageDraw.Draw(img)
        # soft shadow under the board
        sh = Image.new('L', (W2, H2), 0)
        sdr = ImageDraw.Draw(sh)
        corner = [(-bw / 2, -bh / 2, 0), (bw / 2, -bh / 2, 0), (bw / 2, bh / 2, 0), (-bw / 2, bh / 2, 0)]
        pts, _ = cam.project(np.array(corner, float) + np.array([0, 0, -0.1]))
        if circle:
            pass
        sdr.polygon([tuple(p) for p in pts], fill=110)
        sh = sh.filter(ImageFilter.GaussianBlur(14 * SS))
        img.paste(Image.new('RGB', (W2, H2), (120, 126, 134)), (0, 0), sh)
        dr = ImageDraw.Draw(img)
        light = np.array([-0.35, 0.45, 0.82]); light /= np.linalg.norm(light)
        def shade(tri, col):
            n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
            ln = np.linalg.norm(n, axis=1, keepdims=True); ln[ln == 0] = 1
            n = n / ln
            toward = (cam.eye - tri[:, 0])
            flip = (np.einsum('ij,ij->i', n, toward) < 0)[:, None]
            n = np.where(flip, -n, n)
            lam = np.clip(n @ light, 0, 1)
            k = (0.42 + 0.58 * lam)[:, None]
            return np.clip(col * k * 255, 0, 255).astype(int)
        def draw_tris(mask):
            idx = np.nonzero(mask)[0]
            if not len(idx):
                return
            tri = T[idx]; col = C[idx]
            scr, zc = cam.project(tri.reshape(-1, 3))
            scr = scr.reshape(-1, 3, 2); zc = zc.reshape(-1, 3).mean(1)
            order = np.argsort(-zc)
            rgb = shade(tri, col)
            for k in order:
                p = scr[k]
                dr.polygon([(p[0, 0], p[0, 1]), (p[1, 0], p[1, 1]), (p[2, 0], p[2, 1])], fill=(rgb[k, 0], rgb[k, 1], rgb[k, 2]))
        # parts on the far side first (only visible past the board edge)
        draw_tris(S == 1)
        # board: edge walls then the textured face
        if circle:
            n = 120
            rr = circle[2]
            ring = [(rr * math.cos(2 * math.pi * k / n), rr * math.sin(2 * math.pi * k / n)) for k in range(n)]
        else:
            ring = [(-bw / 2, -bh / 2), (bw / 2, -bh / 2), (bw / 2, bh / 2), (-bw / 2, bh / 2)]
        walls = []
        for k in range(len(ring)):
            a, b = ring[k], ring[(k + 1) % len(ring)]
            quad = np.array([(a[0], a[1], 0), (b[0], b[1], 0), (b[0], b[1], THICK), (a[0], a[1], THICK)], float)
            sp, zc = cam.project(quad)
            walls.append((zc.mean(), sp, quad))
        for _, sp, quad in sorted(walls, key=lambda w: -w[0]):
            n_ = np.cross(quad[1] - quad[0], quad[3] - quad[0])
            if np.dot(n_, cam.eye - quad[0]) > 0:
                k = 0.55 + 0.45 * max(0.0, float(np.dot(n_ / (np.linalg.norm(n_) + 1e-9), light)))
                dr.polygon([tuple(p) for p in sp], fill=(int(40 * k + 60), int(120 * k + 40), int(70 * k + 40)))
        # textured face (side == the face seen first); the artwork is in board mm with y down
        w, h = im_tex.size
        def tex_px(X, Y):    # world (X right, Y up, z) -> texture pixel; texture is in the pcb frame, mirrored for the bottom view
            Xp = -X if side == 'bottom' else X
            xm = Xp + cx - x0 + (vw - bw_) / 2
            ym = -Y + cy - y0 + (vh - bh_) / 2
            return xm * w / vw, ym * h / vh
        corners = [(-bw / 2, bh / 2), (bw / 2, bh / 2), (bw / 2, -bh / 2), (-bw / 2, -bh / 2)]
        src = [cam.project(np.array([[X, Y, THICK]], float))[0][0] for X, Y in corners]
        dst = [tex_px(X, Y) for X, Y in corners]
        co = homography(src, dst)
        warped = im_tex.transform((W2, H2), Image.PERSPECTIVE, tuple(co), Image.BICUBIC)
        img.paste(warped.convert('RGB'), (0, 0), warped.split()[3])
        dr = ImageDraw.Draw(img)
        draw_tris(S == 0)
        img = img.resize(size, Image.LANCZOS)
        out = f'{out_prefix}-{view}.png'
        img.save(out)
        outputs.append(out)
        log(f'  3D view {view}: {out} ({len(T)} triangles)')
    return outputs

if __name__ == '__main__':
    pcb, prefix = sys.argv[1], sys.argv[2]
    views = tuple(sys.argv[3].split(',')) if len(sys.argv) > 3 else ('top', 'iso', 'bottom')
    render(pcb, prefix, views)
