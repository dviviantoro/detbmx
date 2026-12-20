import os
"""Raw-component variant: every function lives on the board as an SMD part."""
from model import Board
from blocks import *
import layout

def common_power(b, fuse, load):
    blk_power(b, fuse=fuse)
    blk_buck(b, load)
    blk_usb_ldo(b)

def power_layout(b, t_batt=17, t_sw=34, t_usb=14):
    layout.edge(b, b.find('BATTERY 3S'), 'left', t_batt)
    layout.edge(b, b.find('POWER SWITCH'), 'left', t_sw)
    layout.edge(b, b.find('USB-C'), 'bottom', t_usb, ov=0.3)

# ------------------------------------------------------------------------------------------ checkpoint
def checkpoint():
    b = Board('checkpoint', 'DetBMX - Timer checkpoint (raw components)', 'raw', (72, 52))
    b.notes = ['Pins follow src/checkpoint/main.cpp', 'ESP32-C3-MINI-1 module, VL53L0X chip, AP63205 buck, AP2112K LDO', 'Build two identical boards']
    common_power(b, '1.5A', '1 A')
    blk_mcu(b, {8: 'I2C_SDA', 9: 'I2C_SCL', 0: 'BAT_SENSE'},
            note='GPIO8 and GPIO9 are boot pins: the I2C pull-ups keep both high at power-up.')
    blk_batt_sense(b)
    g = b.group('DISTANCE SENSOR (VL53L0X)', 'Keep the window above the sensor clear of copper, paint and glue.\nI2C address 0x29.')
    u = b.add('U', 'detbmx:VL53L0X', 'VL53L0X', 'OptoDevice:ST_VL53L0X',
              {'11': '+3V3', '1': '+3V3', '2': 'GND', '3': 'GND', '4': 'GND', '6': 'GND', '12': 'GND', '9': 'I2C_SDA', '10': 'I2C_SCL', '5': 'TOF_XSHUT'}, g)
    b.R('10k', '+3V3', 'TOF_XSHUT', g)
    b.R('4k7', '+3V3', 'I2C_SDA', g)
    b.R('4k7', '+3V3', 'I2C_SCL', g)
    b.C('4u7', '+3V3', 'GND', g, fp=FP['c0805'], near=(u, '11'))
    b.C('100n', '+3V3', 'GND', g, near=(u, '1'))
    layout.corners(b)
    b.planes = {'GND': 'B.Cu'}
    power_layout(b)
    layout.module_edge(b, b.find('ESP32-C3-MINI-1'), 'top', 52)
    b.fix(u, 40, 40, 0)
    return b

# ------------------------------------------------------------------------------------------ gate controller
def gate_controller():
    b = Board('gate_controller', 'DetBMX - Gate controller (raw components)', 'raw', tuple(float(v) for v in os.environ.get('GATE_SIZE', '112x84').split('x')))
    b.notes = ['Pins follow src/gate_controller/config.h', 'ESP32-C3-MINI-1, MAX98357A, MAX3485, AP63205 buck', 'Build two identical boards']
    b.extra['plane_last'] = True          # this board routes better with the ground stubs added after the signals
    common_power(b, '3A', '2 A')
    # The 5 V rail feeds the amplifier (about 0.7 A at the loudest into 4 ohm, far less in use) and the 3.3 V regulator of the
    # ESP32 (about 0.35 A in Wi-Fi bursts): about 1 A at the very worst. 0.4 mm carries 1.2 A at +10 C (IPC-2221, 1 oz).
    b.netmin['+5V'] = 0.4
    blk_mcu(b, {1: 'PEDAL', 4: 'MAG_CTRL', 3: 'VOL_UP', 2: 'VOL_DOWN', 20: 'RS485_RO', 21: 'RS485_TX', 0: 'BAT_SENSE',
                5: 'I2S_BCLK', 6: 'I2S_DIN', 7: 'I2S_LRC'},
            note='GPIO2 (volume down) is a boot pin: it has a 10 k pull-down, as on the bench-tested board.\nGPIO20 and GPIO21 carry the RS-485 link.')
    blk_batt_sense(b)
    gi = b.group('PEDAL AND VOLUME BUTTONS', 'Each switch connects 3V3 to its input. 10k pull-down, 1k and 100 nF against noise.')
    blk_input(b, 'PEDAL', 'PEDAL', gi)
    blk_input(b, 'VOLUME UP', 'VOL_UP', gi)
    blk_input(b, 'VOLUME DOWN', 'VOL_DOWN', gi)
    # ---- sound
    ga = b.group('SOUND (MAX98357A)', 'I2S in, 9 dB gain, mono mix (L+R)/2. Speaker 4 to 8 ohm.')
    u = b.add('U', 'Audio:MAX98357A', 'MAX98357A', 'Package_DFN_QFN:TQFN-16-1EP_3x3mm_P0.5mm_EP1.23x1.23mm',
              {'1': 'I2S_DIN', '3': 'GND', '4': 'AMP_SD', '7': '+5V', '8': '+5V', '9': 'SPK_P', '10': 'SPK_N', '11': 'GND',
               '14': 'I2S_LRC', '15': 'GND', '16': 'I2S_BCLK', '17': 'GND'}, ga)
    b.R('1M', '+5V', 'AMP_SD', ga)
    b.C('10u', '+5V', 'GND', ga, fp=FP['c0805'], near=(u, '7'))
    b.C('100n', '+5V', 'GND', ga, near=(u, '8'))
    b.CP('220u 10V', '+5V', 'GND', ga)
    b.add('J', 'Connector_Generic:Conn_01x02', 'SPEAKER', FP['xh2'], {'1': 'SPK_P', '2': 'SPK_N'}, ga)
    # ---- magnet
    gm = b.group('GATE MAGNET DRIVER (low side)', '10k keeps the magnet released while the ESP32 boots or resets, as today.\nKeep the magnet current under 2 A.')
    b.R('100R', 'MAG_CTRL', 'MAG_G', gm)
    b.R('10k', 'MAG_G', 'GND', gm)
    b.add('Q', 'Transistor_FET:AO3400A', 'AO3400A', FP['sot23'], {'1': 'MAG_G', '2': 'GND', '3': 'MAG_N'}, gm)
    b.add('D', 'Device:D_Schottky', 'SS34', FP['smc'], {'1': '+BATT', '2': 'MAG_N'}, gm)
    b.add('J', 'Connector:Screw_Terminal_01x02', 'MAGNET 12V', FP['tb2'], {'1': '+BATT', '2': 'MAG_N'}, gm)
    b.netclass['MAG_N'] = WIDE
    b.netmin['MAG_N'] = 0.8
    # ---- RS-485
    gr = b.group('RS-485 LINK (MAX3485, 3.3 V)', 'Q inverts TX: the driver is on only while a 0 is sent, 1s are held by the 680R bias.\nClose the TERM jumper on both controllers. This circuit is new: try it on a breadboard first.')
    b.add('U', 'Interface_UART:MAX3485', 'MAX3485', FP['soic8'],
          {'1': 'RS485_RO', '2': 'DE_RE', '3': 'DE_RE', '4': 'GND', '5': 'GND', '6': 'BUS_A', '7': 'BUS_B', '8': '+3V3'}, gr)
    b.C('100n', '+3V3', 'GND', gr)
    b.add('Q', 'Transistor_FET:2N7002', '2N7002', FP['sot23'], {'1': 'RS485_TX', '2': 'GND', '3': 'DE_RE'}, gr)
    b.R('100k', '+3V3', 'RS485_TX', gr)
    b.R('4k7', '+3V3', 'DE_RE', gr)
    b.R('10k', '+3V3', 'RS485_RO', gr)
    b.R('680R', '+3V3', 'BUS_A', gr)
    b.R('680R', 'BUS_B', 'GND', gr)
    b.add('JP', 'Jumper:Jumper_2_Open', 'TERM', 'Connector_PinHeader_2.54mm:PinHeader_1x02_P2.54mm_Vertical', {'1': 'BUS_A', '2': 'TERM_MID'}, gr)
    b.R('120R', 'TERM_MID', 'BUS_B', gr)
    b.add('D', 'Diode:SM712_SOT23', 'SM712', FP['sot23'], {'1': 'BUS_A', '2': 'BUS_B', '3': 'GND'}, gr)
    b.add('J', 'Connector:Screw_Terminal_01x03', 'A / B / GND', FP['tb3'], {'1': 'BUS_A', '2': 'BUS_B', '3': 'GND'}, gr)
    # ---- layout
    layout.corners(b)
    b.planes = {'GND': 'B.Cu'}
    power_layout(b, 17, 35, 14)
    layout.module_edge(b, b.find('ESP32-C3-MINI-1'), 'top', 82)
    layout.edge(b, b.find('PEDAL'), 'bottom', 40, ov=-0.3)
    layout.edge(b, b.find('VOLUME UP'), 'bottom', 56, ov=-0.3)
    layout.edge(b, b.find('VOLUME DOWN'), 'bottom', 72, ov=-0.3)
    layout.edge(b, b.find('MAGNET 12V'), 'right', 18)
    layout.edge(b, b.find('SPEAKER'), 'right', 36, ov=-0.3)
    layout.edge(b, b.find('A / B / GND'), 'right', 54)
    return b

# ------------------------------------------------------------------------------------------ light indicator
def light_indicator():
    b = Board('light_indicator', 'DetBMX - Light indicator (raw components)', 'raw', (84, 58))
    b.notes = ['Pins follow src/light_indicator/config.h', 'ESP32-C3-MINI-1, 74AHCT125 data buffer, AP63205 buck', 'Four LED rings hang on the connector: see light_ring', 'Build two identical boards']
    common_power(b, '3A', '2 A')
    blk_mcu(b, {4: 'LED_DATA', 0: 'BAT_SENSE'})
    blk_batt_sense(b)
    g = b.group('RING DATA (3.3 V TO 5 V)', 'The 74AHCT125 on 5 V replaces the level converter. Unused gates are tied off.\n1k stops USB from back-powering the 5 V rail through the buffer input.')
    u = b.add('U', 'detbmx:74AHCT125', '74AHCT125', 'Package_SO:SOIC-14_3.9x8.7mm_P1.27mm',
              {'14': '+5V', '7': 'GND', '1': 'GND', '2': 'BUF_IN', '3': 'BUF_OUT', '4': '+5V', '5': 'GND', '10': '+5V', '9': 'GND', '13': '+5V', '12': 'GND'}, g)
    b.R('1k', 'LED_DATA', 'BUF_IN', g)
    b.R('330R', 'BUF_OUT', 'RING_DATA', g)
    b.C('100n', '+5V', 'GND', g, near=(u, '14'))
    b.CP('1000u 10V', '+5V', 'GND', g, fp=FP['cp10'])
    b.add('J', 'Connector_Generic:Conn_01x03', 'RINGS', FP['xh3'], {'1': '+5V', '2': 'RING_DATA', '3': 'GND'}, g)
    b.netclass['+5V'] = WIDE
    layout.corners(b)
    b.planes = {'GND': 'B.Cu'}
    power_layout(b, 17, 34, 14)
    layout.module_edge(b, b.find('ESP32-C3-MINI-1'), 'top', 62)
    layout.edge(b, b.find('RINGS'), 'bottom', 60, ov=-0.3)
    return b

BOARDS = {'checkpoint': checkpoint, 'gate_controller': gate_controller, 'light_indicator': light_indicator}

# ------------------------------------------------------------------------------------------ LED ring (x4 per light)
def light_ring():
    import math
    b = Board('light_ring', 'DetBMX - LED ring, 12 x WS2812B (raw components)', 'raw', (60, 60))
    b.round_outline = True
    b.notes = ['One ring = 12 LEDs. A light indicator uses 4 rings stacked, wired in series by the in/out connectors', 'Build eight rings for two lights']
    g = b.group('RING', 'Data goes in at IN, through the 12 LEDs in order, and out at OUT for the next ring.\n+5 V and GND pass straight through.')
    leds = []
    for i in range(12):
        n_in = 'RING_IN_DATA' if i == 0 else f'D{i}'
        n_out = 'RING_OUT_DATA' if i == 11 else f'D{i + 1}'
        led = b.add('D', 'LED:WS2812B', 'WS2812B', 'LED_SMD:LED_WS2812B_PLCC4_5.0x5.0mm_P3.2mm',
                    {'1': '+5V', '2': n_out, '3': 'GND', '4': n_in}, g)
        leds.append(led)
        b.C('100n', '+5V', 'GND', g)
    ji = b.add('J', 'Connector_Generic:Conn_01x03', 'IN', FP['xh3'], {'1': '+5V', '2': 'RING_IN_DATA', '3': 'GND'}, g)
    jo = b.add('J', 'Connector_Generic:Conn_01x03', 'OUT', FP['xh3'], {'1': '+5V', '2': 'RING_OUT_DATA', '3': 'GND'}, g)
    b.netclass['+5V'] = 1.0
    cx = cy = 30.0
    for i, led in enumerate(leds):
        a = math.radians(-90 + 30 * i)
        x, y = cx + 21.5 * math.cos(a), cy + 21.5 * math.sin(a)
        # LEDs are rotated to the nearest 90 degrees so the footprints stay axis aligned
        rot = (round((-90 + 30 * i + 90) / 90) * 90) % 360
        b.fix(led, round(x, 2), round(y, 2), rot)
        capx, capy = cx + 15.0 * math.cos(a), cy + 15.0 * math.sin(a)
        cap = f'C{i + 1}'
        b.fix(cap, round(capx, 2), round(capy, 2), rot)
    b.fix(ji, 30, 25, 0)
    b.fix(jo, 30, 35.5, 180)
    b.planes = {'GND': 'B.Cu', '+5V': 'F.Cu'}
    b.extra['gnd_both'] = False
    b.holes = []
    return b

BOARDS['light_ring'] = light_ring

# ------------------------------------------------------------------------------------------ display unit
# firmware order: hardware bit 0..7 of each 74HC595 (QA..QH) lights C D E G F DP A B (src/display/main.cpp HW_BIT)
HW_BIT = {'a': 6, 'b': 7, 'c': 0, 'd': 1, 'e': 2, 'f': 4, 'g': 3, 'dp': 5}
ROT180 = {'a': 'd', 'b': 'e', 'c': 'f', 'd': 'a', 'e': 'b', 'f': 'c', 'g': 'g', 'dp': 'dp'}
QPIN = ['15', '1', '2', '3', '4', '5', '6', '7']          # QA..QH on the 74HC595
OPIN = ['18', '17', '16', '15', '14', '13', '12', '11']   # O1..O8 on the ULN2803A, driven by I1..I8 (pins 1..8)

def display_unit():
    W, H = 164.0, 92.0
    b = Board('display_unit', 'DetBMX - Timer display, 4 digits (raw components)', 'raw', (W, H), layers=4)
    b.notes = ['Pins follow src/display/main.cpp: DATA 4, CLK 5, LATCH 6, BUTTON 0, BAT 1',
               '92 red 1206 LEDs on the front, 74HC595 + ULN2803A on the back of every digit',
               'Third digit is wired as the firmware expects (it was mounted upside down in the old display): all digits are upright here']
    common_power(b, '1.5A', '1 A')
    blk_mcu(b, {4: 'DATA', 5: 'CLK', 6: 'LATCH', 0: 'BUTTON', 1: 'BAT_SENSE'},
            note='GPIO0 is the button input. DATA, CLK and LATCH drive the 74HC595 chain.')
    blk_batt_sense(b)
    gb = b.group('BUTTON', 'Between 3V3 and GPIO0, 10k pull-down: HIGH while pressed.')
    b.add('SW', 'Switch:SW_Push', 'MODE', FP['tact'], {'1': '+3V3', '2': 'BUTTON_RAW'}, gb)
    b.R('10k', 'BUTTON_RAW', 'GND', gb)
    b.R('1k', 'BUTTON_RAW', 'BUTTON', gb)
    b.C('100n', 'BUTTON', 'GND', gb)
    X0 = [10.0, 45.0, 86.0, 121.0]        # left edge of each digit box
    Y0 = 6.0
    SEG_GEOM = {}                          # segment -> (direction, [(x, y) of R, LED1, LED2, LED3])
    pitch = 4.8
    def chain(x, y, dx, dy):
        return [(x + k * pitch * dx, y + k * pitch * dy) for k in range(4)]
    SEG_GEOM['a'] = ('h', chain(5.9, 2.5, 1, 0))
    SEG_GEOM['g'] = ('h', chain(6.4, 23.0, 1, 0))
    SEG_GEOM['d'] = ('h', chain(5.9, 43.5, 1, 0))
    SEG_GEOM['f'] = ('v', chain(2.5, 6.3, 0, 1))
    SEG_GEOM['b'] = ('v', chain(24.5, 6.3, 0, 1))
    SEG_GEOM['e'] = ('v', chain(2.5, 26.3, 0, 1))
    SEG_GEOM['c'] = ('v', chain(24.5, 26.3, 0, 1))
    plan = []        # (digit, segment, hw bit)
    for d in range(4):
        gd = b.group(f'DIGIT {d + 1}' + (' (leftmost)' if d == 0 else ''),
                     'Each segment: 3 red LEDs in series with a resistor from +BATT, switched low by the ULN2803A.\n'
                     '74HC595 outputs QA..QH = hardware bits 0..7.' + ('\nThis digit is wired as if rotated 180 degrees, as the firmware expects.' if d == 2 else ''))
        # chain order: DATA -> digit 4 -> 3 -> 2 -> 1
        sin = 'DATA' if d == 3 else f'SR{d + 2}_OUT'
        sout = f'SR{d + 1}_OUT' if d > 0 else None
        u595 = b.add('U', '74xx:74HC595', '74HC595', 'Package_SO:SOIC-16_3.9x9.9mm_P1.27mm',
                     {'14': sin, '11': 'CLK', '12': 'LATCH', '10': '+3V3', '13': 'GND', '16': '+3V3', '8': 'GND',
                      **({'9': sout} if sout else {}),
                      **{QPIN[k]: f'Q{d + 1}{k}' for k in range(8)}}, gd)
        uln = b.add('U', 'Transistor_Array:ULN2803A', 'ULN2803A', 'Package_SO:SOIC-18W_7.5x11.6mm_P1.27mm',
                    {**{str(k + 1): f'Q{d + 1}{k}' for k in range(8)}, '9': 'GND', '10': '+BATT',
                     **{OPIN[k]: f'K{d + 1}{k}' for k in range(8)}}, gd)
        c595 = b.C('100n', '+3V3', 'GND', gd)
        ux, uy = X0[d], Y0
        b.fix(u595, round(ux + 7.5, 2), round(uy + 32.5, 2), 0, 'bottom')
        b.fix(uln, round(ux + 22.0, 2), round(uy + 32.5, 2), 0, 'bottom')
        b.fix(c595, round(ux + 7.5, 2), round(uy + 25.0, 2), 0, 'bottom')
        for s in 'abcdefg':
            hwbit = HW_BIT[ROT180[s]] if d == 2 else HW_BIT[s]
            kind, pts = SEG_GEOM[s]
            tag = f'{d + 1}{s.upper()}'
            nets = [f'S{tag}_A', f'S{tag}_1', f'S{tag}_2', f'K{d + 1}{hwbit}']
            r = b.R('330R', '+BATT', nets[0], gd, fp=FP['r1206'])
            b.fix(r, round(ux + pts[0][0], 2), round(uy + pts[0][1], 2), 0 if kind == 'h' else 270)
            for k in range(3):
                anode = nets[k]
                cathode = nets[k + 1]
                led = b.add('D', 'Device:LED', 'LED red 1206', 'LED_SMD:LED_1206_3216Metric', {'2': anode, '1': cathode}, gd)
                b.fix(led, round(ux + pts[k + 1][0], 2), round(uy + pts[k + 1][1], 2), 180 if kind == 'h' else 90)
        # decimal point (colon dots for digits 2 and 3)
        hwbit = HW_BIT['dp']
        if d == 2:
            dot = (X0[2] - 7.0, Y0 + 3.0)
        elif d == 1:
            dot = (X0[1] + 27.0 + 7.0, Y0 + 43.5)
        else:
            dot = (X0[d] + 27.0 + 4.0, Y0 + 43.5)
        tag = f'{d + 1}P'
        r = b.R('470R', '+BATT', f'S{tag}_A', gd, fp=FP['r1206'])
        b.fix(r, round(dot[0], 2), round(dot[1] + 4.2, 2), 90, 'bottom')
        l1 = b.add('D', 'Device:LED', 'LED red 1206', 'LED_SMD:LED_1206_3216Metric', {'2': f'S{tag}_A', '1': f'S{tag}_1'}, gd)
        l2 = b.add('D', 'Device:LED', 'LED red 1206', 'LED_SMD:LED_1206_3216Metric', {'2': f'S{tag}_1', '1': f'K{d + 1}{hwbit}'}, gd)
        b.fix(l1, round(dot[0] - 1.2, 2), round(dot[1], 2), 90)
        b.fix(l2, round(dot[0] + 1.2, 2), round(dot[1], 2), 270)
    b.netclass['+3V3'] = 0.5
    b.netclass['+5V'] = 0.5
    # electronics strip on the front below the digits
    zone = (1.0, 54.0, W - 1.0, H - 1.0)
    for g in ('POWER INPUT', '5 V BUCK (AP63205)', 'USB-C AND 3.3 V', 'CONTROLLER (ESP32-C3-MINI-1)', 'BATTERY SENSE', 'BUTTON'):
        b.zones[g] = zone
    layout.corners(b, 3.5)
    b.holes = [(3.5, 3.5, 3.2), (W - 3.5, 3.5, 3.2), (3.5, H - 3.5, 3.2), (W - 3.5, H - 3.5, 3.2)]
    b.planes = {'GND': 'In1.Cu', '+BATT': 'In2.Cu'}
    layout.edge(b, b.find('BATTERY 3S'), 'left', 62)
    layout.edge(b, b.find('POWER SWITCH'), 'left', 78)
    layout.edge(b, b.find('USB-C'), 'bottom', 40, ov=0.3)
    layout.module_edge(b, b.find('ESP32-C3-MINI-1'), 'right', 72)
    b.fix(b.find('MODE'), W - 40, 60, 0)
    return b

BOARDS['display_unit'] = display_unit
