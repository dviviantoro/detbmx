"""Custom symbols (library 'detbmx') for parts KiCad 7 does not have, and module symbols."""
import hwlib
from hwlib import box_symbol, custom, symbol_tree, dump, parse, Str, setprop

I, O, B, P, PI, PO, NC = 'input', 'output', 'bidirectional', 'passive', 'power_in', 'power_out', 'no_connect'

def renamed(lib_id, new):
    t = parse(dump(symbol_tree(lib_id)))
    old = str(t[1])
    t[1] = Str(new)
    def rn(n):
        for c in n:
            if isinstance(c, list):
                if c and c[0] == 'symbol' and str(c[1]).startswith(old + '_'):
                    c[1] = Str(new + str(c[1])[len(old):])
                rn(c)
    rn(t)
    setprop(t, 'Value', new)
    return t

# ---- raw parts --------------------------------------------------------------------------------
custom('AO4407A', renamed('Transistor_FET:IRF7404', 'AO4407A'))      # SOIC-8 P-MOSFET: 1-3 S, 4 G, 5-8 D

# ESP32-C3-MINI-1 (pins from Espressif's KiCad library, datasheet numbering)
custom('ESP32-C3-MINI-1', box_symbol('ESP32-C3-MINI-1', 'U',
    [('8', 'EN', I), ('12', 'GPIO0', B), ('13', 'GPIO1', B), ('5', 'GPIO2', B), ('6', 'GPIO3', B), ('18', 'GPIO4', B),
     ('19', 'GPIO5', B), ('20', 'GPIO6', B), ('21', 'GPIO7', B)],
    [('22', 'GPIO8', B), ('23', 'GPIO9', B), ('16', 'GPIO10', B), ('26', 'GPIO18/D-', B), ('27', 'GPIO19/D+', B),
     ('30', 'GPIO20/RXD', B), ('31', 'GPIO21/TXD', B)],
    top=[('3', '3V3', PI)],
    bottom=[(['1', '2', '11', '14'] + [str(i) for i in range(36, 54)], 'GND', PI)],
    width=20.32, pitch=2.54, desc='ESP32-C3 module with PCB antenna (Espressif)'))

# AP63205 2 A buck, fixed 5 V, TSOT-26
custom('AP63205', box_symbol('AP63205', 'U',
    [('3', 'VIN', PI), ('2', 'EN', I), ('6', 'BST', P)], [('5', 'SW', PO), ('1', 'FB', I)],
    bottom=[('4', 'GND', PI)], width=12.7, pitch=2.54, desc='2 A synchronous buck, 5 V fixed'))

# 74AHCT125 quad buffer (one symbol, all pins)
custom('74AHCT125', box_symbol('74AHCT125', 'U',
    [('2', '1A', I), ('1', '1OE', I), ('5', '2A', I), ('4', '2OE', I), ('9', '3A', I), ('10', '3OE', I), ('12', '4A', I), ('13', '4OE', I)],
    [('3', '1Y', O), ('6', '2Y', O), ('8', '3Y', O), ('11', '4Y', O)],
    top=[('14', 'VCC', PI)], bottom=[('7', 'GND', PI)], width=12.7, pitch=2.54, desc='quad bus buffer, 5 V TTL inputs'))

# VL53L0X time-of-flight chip (LGA-12), pin names after the ST datasheet
custom('VL53L0X', box_symbol('VL53L0X', 'U',
    [('11', 'AVDD', PI), ('1', 'AVDDVCSEL', PI), ('9', 'SDA', B), ('10', 'SCL', I), ('5', 'XSHUT', I), ('7', 'GPIO1', O), ('8', 'DNC', NC)],
    [('2', 'AVSSVCSEL', PI), ('3', 'GND', PI), ('4', 'GND', PI), ('6', 'GND', PI), ('12', 'GND', PI)],
    width=12.7, pitch=2.54, desc='ST VL53L0X ToF ranging sensor'))

# 74HC595 / ULN2803A come from the KiCad library as they are.

# ---- modules (on headers) ------------------------------------------------------------------------
custom('ESP32-C3_SuperMini', box_symbol('ESP32-C3_SuperMini', 'U',
    [('1', 'GPIO5', B), ('2', 'GPIO6', B), ('3', 'GPIO7', B), ('4', 'GPIO8', B), ('5', 'GPIO9', B), ('6', 'GPIO10', B),
     ('7', 'GPIO20/RX', B), ('8', 'GPIO21/TX', B)],
    [('16', '5V', P), ('15', 'GND', PI), ('14', '3V3', PO), ('13', 'GPIO4', B), ('12', 'GPIO3', B), ('11', 'GPIO2', B),
     ('10', 'GPIO1', B), ('9', 'GPIO0', B)], width=20.32, pitch=2.54, desc='ESP32-C3 Super Mini dev board'))
custom('Buck_Module', box_symbol('Buck_Module', 'PS',
    [('1', 'IN+', PI), ('2', 'IN-', P)], [('3', 'OUT+', PO), ('4', 'OUT-', P)], width=15.24, pitch=5.08,
    desc='5 V step-down module, set to 5.0 V before fitting'))
custom('MAX98357A_Module', box_symbol('MAX98357A_Module', 'M',
    [('1', 'LRC', I), ('2', 'BCLK', I), ('3', 'DIN', I), ('4', 'GAIN', P), ('5', 'SD', P), ('6', 'GND', PI), ('7', 'VIN', PI)],
    [('8', 'SPK+', O), ('9', 'SPK-', O)], width=15.24, pitch=2.54, desc='I2S amplifier module'))
custom('VL53L0X_Module', box_symbol('VL53L0X_Module', 'M',
    [('1', 'VIN', PI), ('2', 'GND', PI), ('3', 'SCL', I), ('4', 'SDA', B), ('5', 'GPIO1', O), ('6', 'XSHUT', I)], [],
    width=15.24, pitch=2.54, desc='VL53L0X breakout (GY-530 type)'))
custom('RS485_Module', box_symbol('RS485_Module', 'M',
    [('1', 'VCC', PI), ('2', 'RXD', O), ('3', 'TXD', I), ('4', 'GND', PI)], [('5', 'A', B), ('6', 'B', B)],
    width=15.24, pitch=2.54, desc='TTL to RS-485 module, direction switches by itself, 3.3 V'))
custom('MOSFET_Module', box_symbol('MOSFET_Module', 'M',
    [('1', 'SIG', I), ('2', 'GND', PI)], [('3', 'V+', PI), ('4', 'OUT-', O)], width=15.24, pitch=2.54,
    desc='low side MOSFET switch module'))
custom('LevelShifter_4ch', box_symbol('LevelShifter_4ch', 'M',
    [('1', 'LV1', B), ('2', 'LV2', B), ('3', 'LV', PI), ('4', 'GND', PI), ('5', 'LV3', B), ('6', 'LV4', B)],
    [('7', 'HV1', B), ('8', 'HV2', B), ('9', 'HV', PI), ('10', 'GND', PI), ('11', 'HV3', B), ('12', 'HV4', B)],
    width=15.24, pitch=2.54, desc='4-channel BSS138 logic level converter'))
custom('DisplayBoard_595', box_symbol('DisplayBoard_595', 'M',
    [('1', 'DATA', I), ('2', 'CLK', I), ('3', 'LATCH', I), ('4', 'GND', PI), ('5', 'V+', PI)], [],
    width=15.24, pitch=2.54, desc='4-digit 7-segment board with 74HC595 and ULN2803'))
custom('Digit_Module', box_symbol('Digit_Module', 'J',
    [('1', '+V', PI), ('2', 'A', I), ('3', 'B', I), ('4', 'C', I), ('5', 'D', I)],
    [('6', 'E', I), ('7', 'F', I), ('8', 'G', I), ('9', 'DP', I), ('10', '+V', PI)], width=15.24, pitch=2.54,
    desc='12 V 7-segment digit module, common anode on pins 1 and 10, segments switched to ground'))
