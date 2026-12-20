#include "peer_pairing.h"
#include "installed_peer.h"
#include "mac_address.h"
#include <esp_partition.h>

void PeerPairing::begin(const char *peerName) {
    name_ = peerName;
    prefs_.begin("bmx-pair", false);
    uint8_t saved[6];
    if (prefs_.getBytes("peer", saved, 6) == 6 && !macIsZero(saved)) {
        memcpy(mac_, saved, 6);
        paired_ = true;
    }
    takeInstalled();
    show();
}

// A new install may bring the address along. It is taken over once and then removed, so that an address typed
// later is not overwritten at the next restart.
void PeerPairing::takeInstalled() {
    const esp_partition_t *part = esp_partition_find_first(
        ESP_PARTITION_TYPE_DATA, (esp_partition_subtype_t)INSTALLED_PEER_SUBTYPE, INSTALLED_PEER_PARTITION);
    uint8_t bytes[INSTALLED_PEER_LENGTH], mac[6];
    if (!part || esp_partition_read(part, 0, bytes, sizeof(bytes)) != ESP_OK || !readInstalledPeer(bytes, mac)) return;
    if (!store(mac, true)) return;                 // not saved: try again after the next restart
    esp_partition_erase_range(part, 0, part->size);
    Serial.println("[PAIR] address taken from the install");
}

void PeerPairing::show() const {
    if (paired_) {
        char text[18];
        formatMac(mac_, text);
        Serial.printf("[PAIR] %s: %s\n", name_, text);
    } else {
        Serial.printf("[PAIR] no %s yet. Type: pair AA:BB:CC:DD:EE:FF\n", name_);
    }
}

bool PeerPairing::store(const uint8_t mac[6], bool paired) {
    memcpy(mac_, mac, 6);
    paired_ = paired;
    return prefs_.putBytes("peer", mac_, 6) == 6;
}

void PeerPairing::handleLine(char *line) {
    while (*line == ' ') line++;
    if (strncmp(line, "pair ", 5) == 0) {
        uint8_t mac[6];
        if (!parseMac(line + 5, mac) || macIsZero(mac)) {
            Serial.println("[PAIR] not a MAC address. Example: pair AA:BB:CC:DD:EE:FF");
            return;
        }
        store(mac, true);
        changed_ = true;
        show();
    } else if (strncmp(line, "unpair", 6) == 0) {
        const uint8_t none[6] = {};
        store(none, false);
        changed_ = true;
        show();
    } else if (strncmp(line, "peer", 4) == 0) {
        show();
    } else if (*line != '\0') {
        Serial.println("[PAIR] commands: pair AA:BB:CC:DD:EE:FF | unpair | peer");
    }
}

bool PeerPairing::set(const uint8_t mac[6], bool paired) {
    const uint8_t none[6] = {};
    const bool saved = store(paired ? mac : none, paired);
    show();
    return saved;
}

bool PeerPairing::pollConsole() {
    changed_ = false;
    while (Serial.available() > 0) {
        char c = (char)Serial.read();
        if (c == '\r' || c == '\n') {
            line_[length_] = '\0';
            length_ = 0;
            handleLine(line_);
        } else if (length_ < sizeof(line_) - 1) {
            line_[length_++] = c;
        }
    }
    return changed_;
}
