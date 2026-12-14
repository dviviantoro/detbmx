// How a gate controller learns which light is its own: from the install (the website writes the address next to
// the program) or typed on its serial line. Compiles the real lib/device_status/peer_pairing.cpp.
// Run by tools/run-gate-host-tests.sh.
#include <Arduino.h>
#include <Preferences.h>
#include <esp_partition.h>
#include <peer_pairing.h>
#include <mac_address.h>
#include <map>
#include <string>
#include <vector>

FakeSerial Serial;

static std::map<std::string, std::vector<uint8_t>> saved;   // NVS
static uint8_t flash[4096];                                 // the "peer" area
static bool hasPeerArea = true;

bool Preferences::begin(const char *, bool) { return true; }
size_t Preferences::getBytes(const char *key, void *out, size_t length) {
    auto it = saved.find(key);
    if (it == saved.end() || it->second.size() > length) return 0;
    memcpy(out, it->second.data(), it->second.size());
    return it->second.size();
}
size_t Preferences::putBytes(const char *key, const void *data, size_t length) {
    saved[key].assign((const uint8_t *)data, (const uint8_t *)data + length);
    return length;
}

static const esp_partition_t peerArea = {sizeof(flash)};
const esp_partition_t *esp_partition_find_first(int, int, const char *name) {
    return hasPeerArea && strcmp(name, "peer") == 0 ? &peerArea : nullptr;
}
esp_err_t esp_partition_read(const esp_partition_t *, size_t offset, void *out, size_t length) {
    memcpy(out, flash + offset, length);
    return ESP_OK;
}
esp_err_t esp_partition_erase_range(const esp_partition_t *, size_t offset, size_t length) {
    memset(flash + offset, 0xFF, length);
    return ESP_OK;
}

static int passed = 0, failed = 0;
static void ok(bool condition, const char *name) {
    if (condition) passed++;
    else { failed++; printf("FAIL: %s\n", name); }
}

// What an install writes: "DBMG", version 1, the address, a check byte.
static void install(const char *address) {
    uint8_t record[12] = {'D', 'B', 'M', 'G', 1};
    parseMac(address, record + 5);
    uint8_t check = 0xA5;
    for (int i = 4; i < 11; i++) check ^= record[i];
    record[11] = check;
    memset(flash, 0xFF, sizeof(flash));
    memcpy(flash, record, sizeof(record));
}

static void newBoard() {
    saved.clear();
    memset(flash, 0xFF, sizeof(flash));
    hasPeerArea = true;
}

// Power on: what the controller knows afterwards, "" = no light.
static std::string boot() {
    PeerPairing pairing;
    Serial.out.clear();
    pairing.begin("light indicator");
    if (!pairing.paired()) return "";
    char text[18];
    formatMac(pairing.mac(), text);
    return text;
}

static void type(const char *line) {
    PeerPairing pairing;
    pairing.begin("light indicator");
    Serial.in = std::string(line) + "\n";
    pairing.pollConsole();
}

static const char *A = "A4:CF:12:9B:7E:01";
static const char *B = "A4:CF:12:9B:7E:02";

int main() {
    newBoard();
    ok(boot() == "", "a new board knows no light");

    install(A);
    ok(boot() == A, "the address that came with the install is used at once");
    ok(boot() == A, "and is kept after the next restart");

    type((std::string("pair ") + B).c_str());
    ok(boot() == B, "an address typed later is not overwritten by the old install");
    type("unpair");
    ok(boot() == "", "and after unpair the old install does not come back");

    newBoard();
    type((std::string("pair ") + A).c_str());
    install(B);
    ok(boot() == B, "a new install replaces the address saved before");

    newBoard();
    type((std::string("pair ") + A).c_str());
    install(B);
    flash[7] ^= 0x10;
    ok(boot() == A, "a damaged install record is ignored");

    newBoard();
    type((std::string("pair ") + A).c_str());
    install("00:00:00:00:00:00");
    ok(boot() == A, "an empty address is ignored");
    install("FF:FF:FF:FF:FF:FF");
    ok(boot() == A, "a broadcast address is ignored");

    newBoard();
    type((std::string("pair ") + A).c_str());
    hasPeerArea = false;
    ok(boot() == A, "a board without the area (old layout) still uses what it saved");

    printf("pairing: %d passed, %d failed\n", passed, failed);
    return failed ? 1 : 0;
}
