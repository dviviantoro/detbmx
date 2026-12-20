"""Modular variant: plug-in modules on a carrier board. Protection, connectors and small parts stay on the carrier."""
from model import Board
from blocks import FP, WIDE, blk_power, blk_batt_sense, blk_input
import layout
from design_raw import HW_BIT, ROT180, QPIN, OPIN

FPM = dict(
    mini='detbmx:Module_ESP32-C3_SuperMini', buck='detbmx:Module_Buck_LM2596', amp='detbmx:Module_MAX98357A',
    tof='detbmx:Module_VL53L0X', rs='detbmx:Module_RS485_TTL', fet='detbmx:Module_MOSFET_switch',
    lvl='detbmx:Module_LevelShifter_4ch', digit='detbmx:Module_7seg_digit_1x10',
    dip16='Package_DIP:DIP-16_W7.62mm_Socket', dip18='Package_DIP:DIP-18_W7.62mm_Socket',
    pinhdr2='Connector_PinHeader_2.54mm:PinHeader_1x02_P2.54mm_Vertical',
)
# ESP32-C3 Super Mini pin numbers by GPIO
SM_PIN = {5: '1', 6: '2', 7: '3', 8: '4', 9: '5', 10: '6', 20: '7', 21: '8', 0: '9', 1: '10', 2: '11', 3: '12', 4: '13'}

def blk_buck_module(b, note='Set the module to 5.0 V (trimmer) before fitting it.'):
    g = b.group('5 V BUCK MODULE', note + '\nD1 lowers the 5V pin of the ESP32 board to about 4.6 V and stops USB from feeding the buck output.')
    b.add('PS', 'detbmx:Buck_Module', 'LM2596 5 V module', FPM['buck'], {'1': '+BATT', '2': 'GND', '3': '+5V', '4': 'GND'}, g)
    b.add('D', 'Device:D_Schottky', 'SS14', FP['sma'], {'1': 'MCU_5V', '2': '+5V'}, g)
    b.CP('100u 10V', '+5V', 'GND', g)
    b.C('100n', '+5V', 'GND', g)
    b.netclass['+5V'] = WIDE
    b.netmin['+5V'] = 0.8               # the module's whole load runs through this rail (light rings, amplifier, display)
    b.flags += ['+5V']

def blk_mcu_module(b, gpio, note=''):
    g = b.group('CONTROLLER (ESP32-C3 SUPER MINI)', note + '\nThe module has its own USB-C, regulator, BOOT and RESET buttons.')
    pins = {'14': '+3V3', '15': 'GND', '16': 'MCU_5V'}
    for n, net in gpio.items():
        pins[SM_PIN[n]] = net
    u = b.add('U', 'detbmx:ESP32-C3_SuperMini', 'ESP32-C3 Super Mini', FPM['mini'], pins, g)
    b.C('10u', '+3V3', 'GND', g, fp=FP['c0805'])
    b.netclass['+3V3'] = 0.5
    b.netclass['MCU_5V'] = 0.5
    b.flags += ['+3V3']
    return u

def common_mod(b, fuse, gpio, mcu_note=''):
    blk_power(b, fuse=fuse)
    blk_buck_module(b)
    blk_mcu_module(b, gpio, mcu_note)
    blk_batt_sense(b)

# ------------------------------------------------------------------------------------------ checkpoint
def checkpoint():
    b = Board('checkpoint', 'DetBMX - Timer checkpoint (modular)', 'modular', (92, 62))
    b.notes = ['Pins follow src/checkpoint/main.cpp', 'ESP32-C3 Super Mini, LM2596 5 V module, VL53L0X breakout', 'Build two identical boards']
    common_mod(b, '1.5A', {8: 'I2C_SDA', 9: 'I2C_SCL', 0: 'BAT_SENSE'})
    g = b.group('DISTANCE SENSOR (VL53L0X MODULE)', 'The breakout has its own regulator and pull-ups. I2C address 0x29.\nThe sensor looks up: point the board at the track.')
    b.add('M', 'detbmx:VL53L0X_Module', 'VL53L0X breakout', FPM['tof'], {'1': '+3V3', '2': 'GND', '3': 'I2C_SCL', '4': 'I2C_SDA', '6': 'TOF_XSHUT'}, g)
    b.R('10k', '+3V3', 'TOF_XSHUT', g)
    b.planes = {'GND': 'B.Cu'}
    layout.corners(b, 3.5)
    layout.edge(b, b.find('BATTERY 3S'), 'left', 17)
    layout.edge(b, b.find('POWER SWITCH'), 'left', 33)
    b.fix(b.find('ESP32-C3 Super Mini'), 62, 12.0, 0)
    b.fix(b.find('LM2596 5 V module'), 49, 47, 0)
    b.fix(b.find('VL53L0X breakout'), 80, 36, 0)
    return b

# ------------------------------------------------------------------------------------------ light indicator
def light_indicator():
    b = Board('light_indicator', 'DetBMX - Light indicator (modular)', 'modular', (96, 66))
    b.notes = ['Pins follow src/light_indicator/config.h', 'ESP32-C3 Super Mini, LM2596 5 V module, 4-channel level converter module',
               'Four 12-LED WS2812 ring modules hang on the connector (off the shelf, daisy chained)', 'Build two identical boards']
    common_mod(b, '3A', {4: 'LED_DATA', 0: 'BAT_SENSE'})
    g = b.group('RING DATA (LEVEL CONVERTER MODULE)', 'Channel 1: 3.3 V data in, 5 V data out. The 330R in series and 1000 uF on 5 V are for the rings.\nIf the rings flicker, use the raw variant (74AHCT125).')
    b.add('M', 'detbmx:LevelShifter_4ch', 'BSS138 level converter', FPM['lvl'],
          {'1': 'LED_DATA', '3': '+3V3', '4': 'GND', '7': 'RING_DATA_5V', '9': '+5V', '10': 'GND'}, g)
    b.R('330R', 'RING_DATA_5V', 'RING_DATA', g)
    b.CP('1000u 10V', '+5V', 'GND', g, fp=FP['cp10'])
    b.add('J', 'Connector_Generic:Conn_01x03', 'RINGS', FP['xh3'], {'1': '+5V', '2': 'RING_DATA', '3': 'GND'}, g)
    b.planes = {'GND': 'B.Cu'}
    layout.corners(b, 3.5)
    layout.edge(b, b.find('BATTERY 3S'), 'left', 17)
    layout.edge(b, b.find('POWER SWITCH'), 'left', 33)
    b.fix(b.find('ESP32-C3 Super Mini'), 62, 12.0, 0)
    b.fix(b.find('LM2596 5 V module'), 50, 50, 0)
    b.fix(b.find('BSS138 level converter'), 84, 36, 0)
    layout.edge(b, b.find('RINGS'), 'bottom', 82, ov=-0.3)
    return b

# ------------------------------------------------------------------------------------------ gate controller
def gate_controller():
    b = Board('gate_controller', 'DetBMX - Gate controller (modular)', 'modular', (130, 92))
    b.notes = ['Pins follow src/gate_controller/config.h', 'ESP32-C3 Super Mini, LM2596 5 V module, MAX98357A, TTL-RS485 and MOSFET modules', 'Build two identical boards']
    common_mod(b, '3A', {1: 'PEDAL', 4: 'MAG_CTRL', 3: 'VOL_UP', 2: 'VOL_DOWN', 20: 'RS485_RO', 21: 'RS485_TX', 0: 'BAT_SENSE',
                         5: 'I2S_BCLK', 6: 'I2S_DIN', 7: 'I2S_LRC'},
               'GPIO2 (volume down) is a boot pin: 10k pull-down as on the bench board.')
    gi = b.group('PEDAL AND VOLUME BUTTONS', 'Each switch connects 3V3 to its input. 10k pull-down, 1k and 100 nF against noise.')
    blk_input(b, 'PEDAL', 'PEDAL', gi)
    blk_input(b, 'VOLUME UP', 'VOL_UP', gi)
    blk_input(b, 'VOLUME DOWN', 'VOL_DOWN', gi)
    ga = b.group('SOUND (MAX98357A MODULE)', 'I2S in, mono mix, 9 dB gain with GAIN open. Speaker 4 to 8 ohm.')
    b.add('M', 'detbmx:MAX98357A_Module', 'MAX98357A breakout', FPM['amp'],
          {'1': 'I2S_LRC', '2': 'I2S_BCLK', '3': 'I2S_DIN', '6': 'GND', '7': '+5V', '8': 'SPK_P', '9': 'SPK_N'}, ga)
    b.CP('220u 10V', '+5V', 'GND', ga)
    b.add('J', 'Connector_Generic:Conn_01x02', 'SPEAKER', FP['xh2'], {'1': 'SPK_P', '2': 'SPK_N'}, ga)
    gm = b.group('GATE MAGNET (MOSFET MODULE)', '10k keeps the magnet released while the ESP32 boots. SS34 clamps the coil. Keep the magnet current under the module rating.')
    b.add('M', 'detbmx:MOSFET_Module', 'MOSFET switch module', FPM['fet'], {'1': 'MAG_CTRL', '2': 'GND', '3': '+BATT', '4': 'MAG_N'}, gm)
    b.R('10k', 'MAG_CTRL', 'GND', gm)
    b.add('D', 'Device:D_Schottky', 'SS34', FP['smc'], {'1': '+BATT', '2': 'MAG_N'}, gm)
    b.add('J', 'Connector:Screw_Terminal_01x02', 'MAGNET 12V', FP['tb2'], {'1': '+BATT', '2': 'MAG_N'}, gm)
    b.netclass['MAG_N'] = WIDE          # the magnet's whole current returns through here
    b.netmin['MAG_N'] = 0.8
    gr = b.group('RS-485 LINK (TTL-RS485 MODULE)', 'The module switches direction by itself (3.3 V version). Close TERM on both ends of the cable.')
    b.add('M', 'detbmx:RS485_Module', 'TTL-RS485 module', FPM['rs'], {'1': '+3V3', '2': 'RS485_RO', '3': 'RS485_TX', '4': 'GND', '5': 'BUS_A', '6': 'BUS_B'}, gr)
    b.add('JP', 'Jumper:Jumper_2_Open', 'TERM', FPM['pinhdr2'], {'1': 'BUS_A', '2': 'TERM_MID'}, gr)
    b.R('120R', 'TERM_MID', 'BUS_B', gr)
    b.add('D', 'Diode:SM712_SOT23', 'SM712', FP['sot23'], {'1': 'BUS_A', '2': 'BUS_B', '3': 'GND'}, gr)
    b.add('J', 'Connector:Screw_Terminal_01x03', 'A / B / GND', FP['tb3'], {'1': 'BUS_A', '2': 'BUS_B', '3': 'GND'}, gr)
    b.planes = {'GND': 'B.Cu'}
    layout.corners(b, 3.5)
    layout.edge(b, b.find('BATTERY 3S'), 'left', 17)
    layout.edge(b, b.find('POWER SWITCH'), 'left', 33)
    b.fix(b.find('ESP32-C3 Super Mini'), 70, 12.0, 0)
    b.fix(b.find('LM2596 5 V module'), 36, 70, 0)
    b.fix(b.find('MAX98357A breakout'), 92, 48, 0)
    b.fix(b.find('TTL-RS485 module'), 106, 14, 0)
    b.fix(b.find('MOSFET switch module'), 72, 66, 0)
    layout.edge(b, b.find('PEDAL'), 'bottom', 84, ov=-0.3)
    layout.edge(b, b.find('VOLUME UP'), 'bottom', 98, ov=-0.3)
    layout.edge(b, b.find('VOLUME DOWN'), 'bottom', 112, ov=-0.3)
    layout.edge(b, b.find('MAGNET 12V'), 'right', 70)
    layout.edge(b, b.find('SPEAKER'), 'right', 54, ov=-0.3)
    layout.edge(b, b.find('A / B / GND'), 'right', 32)
    return b

# ------------------------------------------------------------------------------------------ display unit
def display_unit():
    W, H = 188.0, 114.0
    b = Board('display_unit', 'DetBMX - Timer display, 4 digits (modular)', 'modular', (W, H))
    b.notes = ['Pins follow src/display/main.cpp: DATA 4, CLK 5, LATCH 6, BUTTON 0, BAT 1',
               'Four 12 V 7-segment digit modules plug into the carrier; 74HC595 + ULN2803A in DIP sockets',
               'The third digit module is turned 180 degrees, as in the original display']
    common_mod(b, '1.5A', {4: 'DATA', 5: 'CLK', 6: 'LATCH', 0: 'BUTTON', 1: 'BAT_SENSE'}, 'GPIO0 is the button input.')
    gb = b.group('BUTTON', 'Between 3V3 and GPIO0, 10k pull-down: HIGH while pressed.')
    b.add('SW', 'Switch:SW_Push', 'MODE', FP['tact'], {'1': '+3V3', '2': 'BUTTON_RAW'}, gb)
    b.R('10k', 'BUTTON_RAW', 'GND', gb)
    b.R('1k', 'BUTTON_RAW', 'BUTTON', gb)
    b.C('100n', 'BUTTON', 'GND', gb)
    seg_pin = {'a': '2', 'b': '3', 'c': '4', 'd': '5', 'e': '6', 'f': '7', 'g': '8', 'dp': '9'}
    X = [29.0, 69.0, 115.0, 155.0]          # digit module centres
    for d in range(4):
        gd = b.group(f'DIGIT {d + 1}' + (' (leftmost)' if d == 0 else ''),
                     '74HC595 QA..QH = hardware bits 0..7 (C D E G F DP A B), ULN2803A switches each segment to ground.' +
                     ('\nThis digit module is mounted turned 180 degrees, as the firmware expects.' if d == 2 else ''))
        sin = 'DATA' if d == 3 else f'SR{d + 2}_OUT'
        sout = f'SR{d + 1}_OUT' if d > 0 else None
        u595 = b.add('U', '74xx:74HC595', '74HC595', FPM['dip16'],
                     {'14': sin, '11': 'CLK', '12': 'LATCH', '10': '+3V3', '13': 'GND', '16': '+3V3', '8': 'GND',
                      **({'9': sout} if sout else {}), **{QPIN[k]: f'Q{d + 1}{k}' for k in range(8)}}, gd)
        uln = b.add('U', 'Transistor_Array:ULN2803A', 'ULN2803A', FPM['dip18'],
                    {**{str(k + 1): f'Q{d + 1}{k}' for k in range(8)}, '9': 'GND', '10': '+BATT', **{OPIN[k]: f'K{d + 1}{k}' for k in range(8)}}, gd)
        c = b.C('100n', '+3V3', 'GND', gd)
        pins = {'1': '+BATT', '10': '+BATT'}
        for s, p in seg_pin.items():
            pins[p] = f'K{d + 1}{HW_BIT[s]}'
        j = b.add('J', 'detbmx:Digit_Module', '7-seg digit 12 V', FPM['digit'], pins, gd)
        if d == 2:
            b.fix(j, X[d], 7.5, 180)
        else:
            b.fix(j, X[d], 57.0, 0)
        b.fix(u595, round(X[d] - 14.0, 1), 67.0, 0)
        b.fix(uln, round(X[d] + 4.0, 1), 67.0, 0)
        b.fix(c, round(X[d] - 9.5, 1), 63.0, 0)
    b.netclass['+3V3'] = 0.5
    b.planes = {'GND': 'B.Cu'}
    layout.corners(b, 3.5)
    layout.edge(b, b.find('BATTERY 3S'), 'left', 82)
    layout.edge(b, b.find('POWER SWITCH'), 'left', 99)
    b.fix(b.find('ESP32-C3 Super Mini'), 100, 101, 0)
    b.fix(b.find('LM2596 5 V module'), 44, 101, 0)
    b.fix(b.find('MODE'), 156, 101, 0)
    return b

BOARDS = {'checkpoint': checkpoint, 'light_indicator': light_indicator, 'gate_controller': gate_controller, 'display_unit': display_unit}
