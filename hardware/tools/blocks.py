"""Circuit blocks shared by the boards (raw-component variant)."""
import parts  # noqa: registers the custom symbols

FP = dict(
    r='Resistor_SMD:R_0603_1608Metric', r1206='Resistor_SMD:R_1206_3216Metric', r0805='Resistor_SMD:R_0805_2012Metric',
    c='Capacitor_SMD:C_0603_1608Metric', c0805='Capacitor_SMD:C_0805_2012Metric', c1206='Capacitor_SMD:C_1206_3216Metric',
    cp='Capacitor_SMD:CP_Elec_6.3x7.7', cp10='Capacitor_SMD:CP_Elec_10x10.5',
    sma='Diode_SMD:D_SMA', smc='Diode_SMD:D_SMC', sot23='Package_TO_SOT_SMD:SOT-23', soic8='Package_SO:SOIC-8_3.9x4.9mm_P1.27mm',
    xh2='Connector_JST:JST_XH_B2B-XH-A_1x02_P2.50mm_Vertical', xh3='Connector_JST:JST_XH_B3B-XH-A_1x03_P2.50mm_Vertical',
    tb2='TerminalBlock_Phoenix:TerminalBlock_Phoenix_MKDS-1,5-2-5.08_1x02_P5.08mm_Horizontal',
    tb3='TerminalBlock_Phoenix:TerminalBlock_Phoenix_MKDS-1,5-3-5.08_1x03_P5.08mm_Horizontal',
    fuse='Fuse:Fuse_1812_4532Metric', ind='Inductor_SMD:L_Bourns_SRN6045TA',
    tact='Button_Switch_SMD:SW_SPST_TL3342',
    usbc='Connector_USB:USB_C_Receptacle_HRO_TYPE-C-31-M-12', mini1='detbmx:ESP32-C3-MINI-1',
)
GPIO_PIN = {0: '12', 1: '13', 2: '5', 3: '6', 4: '18', 5: '19', 6: '20', 7: '21', 8: '22', 9: '23', 10: '16', 18: '26', 19: '27', 20: '30', 21: '31'}
WIDE = 1.0      # track width for power paths (mm)

def blk_power(b, fuse='3A', switch=True):
    g = b.group('POWER INPUT', 'Battery pack: 3S lithium-ion, 10.2 to 12.6 V.\nF1 limits a fault, Q1 blocks a reversed pack, D1 clips spikes.')
    b.add('J', 'Connector:Screw_Terminal_01x02', 'BATTERY 3S', FP['tb2'], {'1': 'BATT_IN', '2': 'GND'}, g)
    b.add('F', 'Device:Polyfuse', f'{fuse} hold PTC', FP['fuse'], {'1': 'BATT_IN', '2': 'VFUSE'}, g)
    b.add('Q', 'detbmx:AO4407A', 'AO4407A', FP['soic8'], {'1': 'VSW_IN', '2': 'VSW_IN', '3': 'VSW_IN', '4': 'Q1_GATE',
                                                         '5': 'VFUSE', '6': 'VFUSE', '7': 'VFUSE', '8': 'VFUSE'}, g)
    b.R('100k', 'Q1_GATE', 'GND', g)
    b.add('J', 'Connector:Screw_Terminal_01x02', 'POWER SWITCH', FP['tb2'], {'1': 'VSW_IN', '2': '+BATT'}, g)
    b.add('D', 'Device:D_TVS', 'SMAJ15A', FP['sma'], {'1': 'GND', '2': '+BATT'}, g)
    b.CP('100u 25V', '+BATT', 'GND', g)
    b.C('100n', '+BATT', 'GND', g)
    for n in ('BATT_IN', 'VFUSE', 'VSW_IN', '+BATT'):
        b.netclass[n] = WIDE
    b.flags += ['GND', '+BATT']

def blk_buck(b, load='2 A'):
    g = b.group('5 V BUCK (AP63205)', f'Table 3 of the AP63205 datasheet: 4.7 uH, 10 uF in, 2 x 22 uF out, 100 nF bootstrap.\nOutput {load} at most.')
    u = b.add('U', 'detbmx:AP63205', 'AP63205', 'Package_TO_SOT_SMD:TSOT-23-6',
              {'3': '+BATT', '2': '+BATT', '6': 'BUCK_BST', '5': 'BUCK_SW', '1': '+5V', '4': 'GND'}, g)
    b.C('10u 25V', '+BATT', 'GND', g, fp=FP['c1206'], near=(u, '3'))
    b.C('100n 25V', '+BATT', 'GND', g, near=(u, '3'))
    b.C('100n', 'BUCK_BST', 'BUCK_SW', g, near=(u, '6'))
    b.add('L', 'Device:L', '4.7u 3A', FP['ind'], {'1': 'BUCK_SW', '2': '+5V'}, g)
    b.C('22u 10V', '+5V', 'GND', g, fp=FP['c1206'])
    b.C('22u 10V', '+5V', 'GND', g, fp=FP['c1206'])
    b.CP('100u 10V', '+5V', 'GND', g)
    for n in ('BUCK_SW', '+5V'):
        b.netclass[n] = WIDE
    b.netmin['BUCK_SW'] = 0.6           # the inductor current (up to 3 A peak) flows here
    b.netmin['+5V'] = 0.5
    b.flags += ['+5V']

def blk_usb_ldo(b):
    g = b.group('USB-C AND 3.3 V', 'USB-C is for flashing and for logic power with no battery (amplifier and LEDs stay off).\n'
                                   'D2 and D3 keep USB and the buck from feeding each other.')
    b.add('J', 'Connector:USB_C_Receptacle_USB2.0_16P', 'USB-C', FP['usbc'],
          {'A1': 'GND', 'B12': 'GND', 'A12': 'GND', 'B1': 'GND', 'A4': 'VBUS', 'A9': 'VBUS', 'B4': 'VBUS', 'B9': 'VBUS',
           'A5': 'USB_CC1', 'B5': 'USB_CC2', 'A6': 'USB_DP', 'B6': 'USB_DP', 'A7': 'USB_DM', 'B7': 'USB_DM', 'S1': 'GND'}, g)
    b.R('5k1', 'USB_CC1', 'GND', g)
    b.R('5k1', 'USB_CC2', 'GND', g)
    b.add('U', 'Power_Protection:USBLC6-2SC6', 'USBLC6-2SC6', 'Package_TO_SOT_SMD:SOT-23-6',
          {'1': 'USB_DM', '6': 'USB_DM', '3': 'USB_DP', '4': 'USB_DP', '2': 'GND', '5': 'VBUS'}, g)
    b.add('D', 'Device:D_Schottky', 'SS14', FP['sma'], {'1': 'VIN_LDO', '2': 'VBUS'}, g)
    b.add('D', 'Device:D_Schottky', 'SS14', FP['sma'], {'1': 'VIN_LDO', '2': '+5V'}, g)
    u = b.add('U', 'Regulator_Linear:AP2112K-3.3', 'AP2112K-3.3', 'Package_TO_SOT_SMD:SOT-23-5',
              {'1': 'VIN_LDO', '3': 'VIN_LDO', '2': 'GND', '5': '+3V3'}, g)
    b.C('10u', 'VIN_LDO', 'GND', g, fp=FP['c0805'], near=(u, '1'))
    b.C('10u', '+3V3', 'GND', g, fp=FP['c0805'], near=(u, '5'))
    b.netclass['VIN_LDO'] = 0.5
    b.netclass['VBUS'] = 0.5
    b.netclass['+3V3'] = 0.5
    b.netmin['+3V3'] = 0.35
    b.flags += ['+3V3']

def blk_mcu(b, gpio, boot_pullup=True, note=''):
    """gpio: {gpio number: net}. Adds the module, its reset/boot parts and decoupling."""
    g = b.group('CONTROLLER (ESP32-C3-MINI-1)', note)
    pins = {'3': '+3V3', '8': 'MCU_EN', '26': 'USB_DM', '27': 'USB_DP', '1': 'GND'}
    for n, net in gpio.items():
        pins[GPIO_PIN[n]] = net
    if 8 not in gpio:
        pins[GPIO_PIN[8]] = 'GPIO8_PU'
    if 9 not in gpio:
        pins[GPIO_PIN[9]] = 'BOOT'
    u = b.add('U', 'detbmx:ESP32-C3-MINI-1', 'ESP32-C3-MINI-1', FP['mini1'], pins, g)
    b.C('10u', '+3V3', 'GND', g, fp=FP['c0805'], near=(u, '3'))
    b.C('100n', '+3V3', 'GND', g, near=(u, '3'))
    b.R('10k', '+3V3', 'MCU_EN', g)
    b.C('1u', 'MCU_EN', 'GND', g)
    b.add('SW', 'Switch:SW_Push', 'RESET', FP['tact'], {'1': 'MCU_EN', '2': 'GND'}, g)
    boot = 'BOOT' if 9 not in gpio else gpio[9]
    b.add('SW', 'Switch:SW_Push', 'BOOT', FP['tact'], {'1': boot, '2': 'GND'}, g)
    if 9 not in gpio:
        b.R('10k', '+3V3', 'BOOT', g)
    if 8 not in gpio:
        b.R('10k', '+3V3', 'GPIO8_PU', g)

def blk_batt_sense(b, net='BAT_SENSE'):
    g = b.group('BATTERY SENSE', '100k + 18k divider: 12.6 V gives 1.92 V at the pin.')
    b.R('100k 1%', '+BATT', net, g)
    b.R('18k 1%', net, 'GND', g)
    b.C('100n', net, 'GND', g)

def blk_input(b, name, net, group):
    """Switch between 3V3 and the pin, 10k pull-down on the connector side, 1k + 100n filter."""
    raw = f'{net}_RAW'
    b.add('J', 'Connector_Generic:Conn_01x02', name, FP['xh2'], {'1': '+3V3', '2': raw}, group)
    b.R('10k', raw, 'GND', group)
    b.R('1k', raw, net, group)
    b.C('100n', net, 'GND', group)
