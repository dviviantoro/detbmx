"""Footprints and simple 3D models for the plug-in modules of the modular variant (written to hardware/lib).

All module dimensions are typical values for the usual hobby modules: confirm them against the module you buy
(pin order and row spacing above all) before ordering boards."""
import os
from vrmlgen import *

LIB = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'lib'))
PRETTY = os.path.join(LIB, 'detbmx.pretty')
MODELS = os.path.join(LIB, '3dmodels')
SOCKET_H = 8.5          # height of a female header above the board (mm)

def fmt(v):
    return f'{v:.3f}'.rstrip('0').rstrip('.') if '.' in f'{v:.3f}' else f'{v:.3f}'

class FP:
    def __init__(self, name, descr, model=None):
        self.name, self.descr, self.model = name, descr, model
        self.items = []
        self.pads = []
        self.xs = []; self.ys = []

    def pad(self, num, x, y, d=1.7, drill=1.0, shape='circle', w=None, h=None):
        shape = 'rect' if shape == 'rect' else ('oval' if shape == 'oval' else 'circle')
        w = w or d; h = h or d
        self.pads.append(f'  (pad "{num}" thru_hole {shape} (at {fmt(x)} {fmt(y)}) (size {fmt(w)} {fmt(h)}) (drill {fmt(drill)}) (layers "*.Cu" "*.Mask"))')
        self.xs += [x - w / 2, x + w / 2]; self.ys += [y - h / 2, y + h / 2]

    def rect(self, layer, x1, y1, x2, y2, width=0.12):
        for (a, b, c, d) in ((x1, y1, x2, y1), (x2, y1, x2, y2), (x2, y2, x1, y2), (x1, y2, x1, y1)):
            self.items.append(f'  (fp_line (start {fmt(a)} {fmt(b)}) (end {fmt(c)} {fmt(d)}) (layer "{layer}") (width {width}))')

    def line(self, layer, x1, y1, x2, y2, width=0.12):
        self.items.append(f'  (fp_line (start {fmt(x1)} {fmt(y1)}) (end {fmt(x2)} {fmt(y2)}) (layer "{layer}") (width {width}))')

    def text(self, s, x, y, layer='F.SilkS', size=1.0):
        self.items.append(f'  (fp_text user "{s}" (at {fmt(x)} {fmt(y)}) (layer "{layer}") (effects (font (size {size} {size}) (thickness 0.15))))')

    def save(self, body_rect, pad_names_on_silk=True):
        x1, y1, x2, y2 = body_rect
        self.rect('F.Fab', x1, y1, x2, y2, 0.1)
        self.rect('F.SilkS', x1, y1, x2, y2, 0.15)
        cx1 = min(x1, min(self.xs)) - 0.4; cy1 = min(y1, min(self.ys)) - 0.4
        cx2 = max(x2, max(self.xs)) + 0.4; cy2 = max(y2, max(self.ys)) + 0.4
        self.rect('F.CrtYd', cx1, cy1, cx2, cy2, 0.05)
        txt = [f'(footprint "{self.name}" (version 20221018) (generator detbmx_tools)', '  (layer "F.Cu")',
               f'  (descr "{self.descr}")', '  (tags "module")', '  (attr through_hole)',
               f'  (fp_text reference "REF**" (at 0 {fmt(cy1 - 1.2)}) (layer "F.SilkS") (effects (font (size 1 1) (thickness 0.15))))',
               f'  (fp_text value "{self.name}" (at 0 {fmt(cy2 + 1.2)}) (layer "F.Fab") (effects (font (size 1 1) (thickness 0.15))))']
        txt += self.items + self.pads
        if self.model:
            txt.append(f'  (model "${{KIPRJMOD}}/../../lib/3dmodels/{self.model}" (offset (xyz 0 0 0)) (scale (xyz 1 1 1)) (rotate (xyz 0 0 0)))')
        txt.append(')')
        os.makedirs(PRETTY, exist_ok=True)
        open(os.path.join(PRETTY, self.name + '.kicad_mod'), 'w').write('\n'.join(txt) + '\n')

def socket_strip(m, n, x, y0, pitch=2.54):
    """female header model: black housing, one box per pin position (y up in models: pcb y is mirrored)"""
    m.box(x - 1.27, -(y0 + (n - 1) * pitch) - 1.27, 0, x + 1.27, -y0 + 1.27, SOCKET_H, BLACK)
    for k in range(n):
        m.box(x - 0.25, -(y0 + k * pitch) - 0.25, 0, x + 0.25, -(y0 + k * pitch) + 0.25, 0.1, GOLD)

def pcb_box(m, x1, y1, x2, y2, z1, z2, col):          # pcb coordinates (y down) -> model (y up)
    m.box(x1, -y2, z1, x2, -y1, z2, col)

def make_all():
    # ---------------- ESP32-C3 Super Mini: two 1x8 rows 15.24 mm apart, USB-C end at the top (-y)
    f = FP('Module_ESP32-C3_SuperMini', 'ESP32-C3 Super Mini on two 1x8 female headers, 15.24 mm between the rows (confirm on your board)', 'module_supermini.wrl')
    ys = [-8.89 + 2.54 * k for k in range(8)]
    for k in range(8):
        f.pad(16 - k, -7.62, ys[k], shape='rect' if k == 0 else 'circle')       # left column: 5V ... GPIO0 (pins 16..9)
        f.pad(1 + k, 7.62, ys[k])                                            # right column: GPIO5 ... GPIO21 (pins 1..8)
    f.text('USB', 0, -10.4, size=0.9)
    f.save((-9.0, -11.26, 9.0, 11.26))
    m = Model()
    socket_strip(m, 8, -7.62, -8.89); socket_strip(m, 8, 7.62, -8.89)
    z0 = SOCKET_H + 0.2
    pcb_box(m, -9.0, -11.26, 9.0, 11.26, z0, z0 + 1.2, (0.12, 0.12, 0.14))
    pcb_box(m, -4.4, -11.9, 4.4, -6.6, z0 + 1.2, z0 + 4.4, METAL)               # USB-C shell
    pcb_box(m, -3.0, -3.0, 3.0, 3.0, z0 + 1.2, z0 + 2.1, BLACK)                 # chip
    pcb_box(m, -6.8, 5.4, -4.6, 7.4, z0 + 1.2, z0 + 2.6, METAL)
    m.save(f'{MODELS}/module_supermini.wrl')
    # ---------------- generic header modules: (name, pins left list, optional second column)
    def strip_module(name, descr, model, cols, body, col=BLUE, height=2.0, label=None):
        """cols: list of (x, [pin numbers top to bottom], y of first pin)"""
        f = FP(name, descr, model)
        mm_ = Model()
        for (x, pins, y0) in cols:
            for k, p in enumerate(pins):
                f.pad(p, x, y0 + 2.54 * k, shape='rect' if (k == 0 and p in (1,)) else 'circle')
            socket_strip(mm_, len(pins), x, y0)
        f.save(body)
        x1, y1, x2, y2 = body
        z0 = SOCKET_H + 0.2
        pcb_box(mm_, x1, y1, x2, y2, z0, z0 + 1.2, col)
        return f, mm_, z0
    # MAX98357A amplifier breakout: 1x7 signal header + 1x2 speaker header
    f, m, z0 = strip_module('Module_MAX98357A', 'MAX98357A I2S amplifier breakout, 1x7 header (LRC BCLK DIN GAIN SD GND VIN) and 1x2 speaker header', 'module_max98357a.wrl',
                            [(0, [1, 2, 3, 4, 5, 6, 7], -7.62), (8.89, [8, 9], -1.27)], (-2.2, -10.0, 10.9, 9.5))
    pcb_box(m, 1.5, -3.5, 5.5, 0.5, z0 + 1.2, z0 + 2.0, BLACK)
    pcb_box(m, 8.0, -3.0, 10.5, 2.4, z0 + 1.2, z0 + 6.0, (0.1, 0.35, 0.8))   # speaker screw terminal
    m.save(f'{MODELS}/module_max98357a.wrl')
    # VL53L0X breakout (GY-530 style): 1x6 header; the sensor faces up
    f, m, z0 = strip_module('Module_VL53L0X', 'VL53L0X breakout, 1x6 header (VIN GND SCL SDA GPIO1 XSHUT)', 'module_vl53l0x.wrl',
                            [(0, [1, 2, 3, 4, 5, 6], -6.35)], (-5.0, -8.6, 6.6, 8.6))
    pcb_box(m, 1.0, -3.0, 4.2, -0.6, z0 + 1.2, z0 + 2.4, BLACK)
    m.save(f'{MODELS}/module_vl53l0x.wrl')
    # RS-485 module: 1x4 TTL header, 1x2 bus header (A, B)
    f, m, z0 = strip_module('Module_RS485_TTL', 'TTL to RS-485 module (3.3 V, automatic direction), 1x4 header VCC RXD TXD GND and 1x2 header A B', 'module_rs485.wrl',
                            [(0, [1, 2, 3, 4], -3.81), (13.0, [5, 6], -1.27)], (-2.2, -7.5, 15.3, 6.0), col=(0.1, 0.2, 0.6))
    pcb_box(m, 3.0, -4.0, 8.0, 0.5, z0 + 1.2, z0 + 2.0, BLACK)
    m.save(f'{MODELS}/module_rs485.wrl')
    # MOSFET switch module: SIG GND header, V+ OUT- header
    f, m, z0 = strip_module('Module_MOSFET_switch', 'Low-side MOSFET switch module, 1x2 header SIG GND and 1x2 header V+ OUT-', 'module_mosfet.wrl',
                            [(0, [1, 2], -1.27), (15.24, [3, 4], -1.27)], (-2.2, -4.5, 17.5, 4.5), col=(0.7, 0.1, 0.1))
    pcb_box(m, 5.0, -2.5, 10.0, 2.5, z0 + 1.2, z0 + 4.5, METAL)
    m.save(f'{MODELS}/module_mosfet.wrl')
    # 4-channel logic level converter: 1x6 + 1x6, rows 12.7 mm apart
    f = FP('Module_LevelShifter_4ch', '4-channel BSS138 logic level converter, two 1x6 headers 12.7 mm apart: LV1 LV2 LV GND LV3 LV4 / HV1 HV2 HV GND HV3 HV4', 'module_levelshifter.wrl')
    m = Model()
    for k in range(6):
        f.pad(1 + k, -6.35, -6.35 + 2.54 * k, shape='rect' if k == 0 else 'circle')
        f.pad(7 + k, 6.35, -6.35 + 2.54 * k)
    socket_strip(m, 6, -6.35, -6.35); socket_strip(m, 6, 6.35, -6.35)
    f.save((-8.0, -8.5, 8.0, 8.5))
    pcb_box(m, -8.0, -8.5, 8.0, 8.5, SOCKET_H + 0.2, SOCKET_H + 1.4, (0.1, 0.25, 0.5))
    m.save(f'{MODELS}/module_levelshifter.wrl')
    # LM2596-type buck module: four corner pads
    f = FP('Module_Buck_LM2596', 'LM2596 type step-down module 43 x 21 mm, four solder pads: IN+ IN- (left) OUT+ OUT- (right). Set 5.0 V before fitting.', 'module_buck.wrl')
    f.pad(1, -19.05, -7.62, d=2.4, drill=1.2, shape='rect'); f.pad(2, -19.05, 7.62, d=2.4, drill=1.2)
    f.pad(3, 19.05, -7.62, d=2.4, drill=1.2); f.pad(4, 19.05, 7.62, d=2.4, drill=1.2)
    f.text('IN+', -15.2, -7.62, size=0.8); f.text('IN-', -15.2, 7.62, size=0.8); f.text('OUT+', 15.0, -7.62, size=0.8); f.text('OUT-', 15.0, 7.62, size=0.8)
    f.save((-21.6, -10.5, 21.6, 10.5))
    m = Model()
    for (x, y) in ((-19.05, -7.62), (-19.05, 7.62), (19.05, -7.62), (19.05, 7.62)):
        m.cyl(x, -y, 0, 3.0, 0.7, METAL)
    pcb_box(m, -21.6, -10.5, 21.6, 10.5, 3.0, 4.6, BLUE)
    pcb_box(m, -12.0, -6.0, -2.0, 6.0, 4.6, 14.0, (0.15, 0.15, 0.17))                 # electrolytic can
    pcb_box(m, 3.0, -7.0, 13.0, 7.0, 4.6, 10.5, (0.12, 0.12, 0.12))                   # inductor
    pcb_box(m, 14.0, -9.0, 19.0, -5.0, 4.6, 12.0, (0.15, 0.15, 0.17))
    pcb_box(m, -2.0, 6.0, 3.0, 9.5, 4.6, 8.0, (0.15, 0.4, 0.8))                       # trimmer
    m.save(f'{MODELS}/module_buck.wrl')
    # 7-segment digit module: 1x10 header along the bottom edge; body drawn above it (pins: 1 +V, 2..8 A..G, 9 DP, 10 +V)
    f = FP('Module_7seg_digit_1x10', '12 V 7-segment digit module, 1x10 header along the bottom edge: +V A B C D E F G DP +V. Body 30 x 50 mm drawn above the header.', 'module_digit.wrl')
    m = Model()
    for k in range(10):
        f.pad(1 + k, -11.43 + 2.54 * k, 0, shape='rect' if k == 0 else 'circle')
    socket_strip(m, 1, 0, 0)
    m.shapes.clear()
    for k in range(10):
        m.box(-11.43 + 2.54 * k - 1.27, -1.27, 0, -11.43 + 2.54 * k + 1.27, 1.27, SOCKET_H, BLACK)
    f.save((-15.0, -51.0, 15.0, 2.0))
    z0 = SOCKET_H + 0.2
    pcb_box(m, -15.0, -51.0, 15.0, 1.5, z0, z0 + 1.6, (0.08, 0.08, 0.09))
    seg = lambda x1, y1, x2, y2: pcb_box(m, x1, y1, x2, y2, z0 + 1.6, z0 + 2.4, RED)
    seg(-8, -44, 8, -40); seg(-8, -26, 8, -22); seg(-8, -8, 8, -4)
    seg(-12, -39, -8.5, -27); seg(8.5, -39, 12, -27); seg(-12, -21, -8.5, -9); seg(8.5, -21, 12, -9)
    m.save(f'{MODELS}/module_digit.wrl')
    return True

if __name__ == '__main__':
    make_all()
    print('footprints:', sorted(x for x in os.listdir(PRETTY) if x.startswith('Module')))
