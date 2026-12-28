#include "board_update.h"
#include "board_net.h"
#include "board_bundle.h"
#include "update_page.h"

#include <ESPmDNS.h>
#include <Preferences.h>
#include <Update.h>
#include <WebServer.h>
#include <WiFi.h>
#include <esp_mac.h>
#include <esp_ota_ops.h>
#include <esp_partition.h>
#include <mac_address.h>
#include <idle_sleep.h>
#include <deep_sleep.h>
#include <radio.h>             // RADIO_TX_POWER and RADIO_TX_POWER_GATE: what the boards of this kit are known to need

#if __has_include("fw_version.h")
#include "fw_version.h"       // written by tools/fw_version.py at every build: FW_VERSION and FW_BUILD
#endif
#ifndef FW_VERSION
#define FW_VERSION "local"
#endif
#ifndef FW_BUILD
#define FW_BUILD 0
#endif
#ifndef DETBMX_KIND
#error "DETBMX_KIND is not defined: the environment in platformio.ini must say which kind of board this is"
#endif

// What makes a program of this kind recognisable to the boards of this kind (board_net.h: UploadCheck). The text is
// printed at boot, so the linker cannot drop it.
static const char MARKER[] = "DETBMX-FW:" DETBMX_KIND ":" FW_VERSION;

// The program of a board is only kept after it has run for a while (confirm()). Until then the bootloader goes back to
// the old program if the board resets.
extern "C" bool verifyRollbackLater() { return true; }

namespace boardupdate {

static const uint32_t CONFIRM_AFTER_MS = 6000;       // a new program is kept after it has run this long
static const uint32_t IDLE_LEAVE_MS    = 600000;     // 10 minutes without a request: back to normal work
static const uint32_t PEDAL_LEAVE_MS   = 700;        // the pedal / button held this long leaves update mode
static const uint32_t JOIN_MS          = 12000;      // one attempt that neither joins nor fails by itself
static const uint32_t JOIN_ALL_MS      = 20000;      // all attempts together (a wrong password must not hold the board for long)
static const uint32_t SCAN_CHANNEL_MS  = 110;

static Hooks            H = {};
static boardnet::Network NET;          // what this run joined with (and the name it answers to)
static boardnet::Network SAVED;        // what is in the flash now: a change from an update file starts from it
static WebServer       *srv = nullptr;
static bool             confirmPending = false;
static uint32_t         lastRequestMs = 0;
static uint32_t         restartAtMs = 0;
static bool             uploading = false;
static bool             uploadOk = false;
static char             uploadError[96] = "";
static boardnet::UploadCheck check;
static int              percent = 0;

// A file that is being received: a plain program, or an update file (a header with settings, then the program).
enum class Mode : uint8_t { Unknown, Plain, Bundle };
static Mode                    mode = Mode::Unknown;
static boardnet::BundleReader  bundle;
static boardnet::FileSettings  fileSettings;
static bool                    programStarted = false;
static size_t                  fileTotal = 0;
static uint8_t                 plainSha[32];
static bool                    plainHaveSha = false;
static const esp_partition_t  *targetSlot = nullptr;
static char                    appliedList[64] = "", failedList[64] = "", newName[boardnet::NAME_CHARS + 1] = "";

const char *marker() { return MARKER; }

bool writeArea(const char *name, int subtype, const uint8_t *data, size_t length) {
    const esp_partition_t *part = esp_partition_find_first(ESP_PARTITION_TYPE_DATA, (esp_partition_subtype_t)subtype, name);
    if (!part || length > part->size) return false;
    return esp_partition_erase_range(part, 0, part->size) == ESP_OK && esp_partition_write(part, 0, data, length) == ESP_OK;
}

static bool loadNet(boardnet::Network &n) {
    const esp_partition_t *part = esp_partition_find_first(
        ESP_PARTITION_TYPE_DATA, (esp_partition_subtype_t)boardnet::PARTITION_SUBTYPE, boardnet::PARTITION_NAME);
    uint8_t bytes[boardnet::RECORD_MAX + 3];
    if (!part || esp_partition_read(part, 0, bytes, sizeof(bytes)) != ESP_OK) return false;
    return boardnet::readRecord(bytes, sizeof(bytes), DETBMX_KIND, n);
}

static bool saveNet(const boardnet::Network &n) {
    uint8_t bytes[boardnet::RECORD_MAX];
    const size_t len = boardnet::makeRecord(n, DETBMX_KIND, bytes);
    return len > 0 && writeArea(boardnet::PARTITION_NAME, boardnet::PARTITION_SUBTYPE, bytes, len);
}

static void setSkip(bool on) {
    Preferences p;
    if (!p.begin("bmx-net", false)) return;
    if (on) p.putBool("skip", true);
    else p.remove("skip");
    p.end();
}

static void show(Phase phase, int pct) {
    if (H.show) H.show(phase, pct);
}

// Update mode is over: the board starts again, and does not look for the hotspot this time.
[[noreturn]] static void restartNormal(const char *why) {
    Serial.printf("[UPDATE] %s: restarting into normal work\n", why);
    Serial.flush();
    setSkip(true);
    delay(150);
    ESP.restart();
    while (true) delay(1000);
}

static void touch() { lastRequestMs = millis(); }

// ---------------------------------------------------------------------------
// The page's requests
// ---------------------------------------------------------------------------

static const char *kindLabel() {
    const char *k = DETBMX_KIND;
    if (!strcmp(k, "gate")) return "detbmx-gate";
    if (!strcmp(k, "light")) return "detbmx-light";
    if (!strcmp(k, "display")) return "detbmx-display";
    return "detbmx-checkpoint";
}

static void sendJson(int code, const String &body) {
    srv->sendHeader("Cache-Control", "no-store");
    srv->send(code, "application/json", body);
}

static void sendError(int code, const char *text) {
    char esc[160];
    boardnet::jsonEscape(text, esc, sizeof(esc));
    sendJson(code, String("{\"ok\":false,\"error\":\"") + esc + "\"}");
}

static void addText(String &j, const char *key, const char *value) {
    char esc[200];
    boardnet::jsonEscape(value, esc, sizeof(esc));
    j += "\""; j += key; j += "\":\""; j += esc; j += "\",";
}

static void handleRoot() {
    touch();
    srv->sendHeader("Cache-Control", "no-store");
    srv->send_P(200, "text/html", UPDATE_PAGE);
}

static void handleStatus() {
    touch();
    uint8_t mac[6];
    char macText[18];
    esp_read_mac(mac, ESP_MAC_WIFI_STA);
    formatMac(mac, macText);
    const esp_partition_t *running = esp_ota_get_running_partition();

    String j;
    j.reserve(900);
    j += "{\"ok\":true,";
    addText(j, "name", SAVED.name);        // what the board is called from the next restart on (an update file may change it)
    addText(j, "kind", DETBMX_KIND);
    addText(j, "label", kindLabel());
    addText(j, "version", FW_VERSION);
    j += "\"build\":" + String((long)FW_BUILD) + ",";
    addText(j, "mac", macText);
    addText(j, "ip", WiFi.localIP().toString().c_str());
    addText(j, "ssid", WiFi.SSID().c_str());
    j += "\"rssi\":" + String(WiFi.RSSI()) + ",";
    addText(j, "slot", running ? running->label : "?");
    const int mv = H.batteryMv ? H.batteryMv() : 0;
    j += "\"battery\":{\"mv\":" + String(mv) + ",\"low\":" + ((H.batteryLow && H.batteryLow()) ? "true" : "false") + "},";
    j += "\"idle\":" + String(idleMinutesInstalled(0)) + ",";
    uint32_t lo, hi;
    if (H.waitGet && H.waitGet(lo, hi)) j += "\"wait\":{\"min\":" + String(lo) + ",\"max\":" + String(hi) + "},";
    if (H.partnerGet && H.partnerLabel) {
        uint8_t pm[6];
        char pt[18] = "";
        if (H.partnerGet(pm)) formatMac(pm, pt);
        j += "\"partner\":{";
        addText(j, "label", H.partnerLabel);
        addText(j, "kind", H.partnerKind ? H.partnerKind : "");
        addText(j, "mac", pt);
        if (j.endsWith(",")) j.remove(j.length() - 1);
        j += "},";
    }
    unsigned cmin, cmax, pct;
    if (H.rangeGet && H.rangeGet(cmin, cmax, pct))
        j += "\"range\":{\"min\":" + String(cmin) + ",\"max\":" + String(cmax) + ",\"pct\":" + String(pct) + "},";
    if (j.endsWith(",")) j.remove(j.length() - 1);
    j += "}";
    sendJson(200, j);
}

// ---- writing a setting: what an update file asks for ----

static bool writeSleep(uint16_t minutes) {
    if (idleMinutesInstalled(0) == minutes) return true;           // what is already there is not written again (flash wear)
    uint8_t rec[idle::RECORD_LENGTH];
    idle::makeRecord(minutes, rec);
    return writeArea(idle::PARTITION_NAME, idle::PARTITION_SUBTYPE, rec, sizeof(rec));
}

static bool writeWait(uint32_t minMs, uint32_t maxMs) {
    uint32_t lo, hi;
    if (H.waitGet && H.waitGet(lo, hi) && lo == minMs && hi == maxMs) return true;
    return H.waitSet(minMs, maxMs);
}

static bool writeRange(unsigned minCm, unsigned maxCm, unsigned pct) {
    unsigned a, b, c;
    if (H.rangeGet && H.rangeGet(a, b, c) && a == minCm && b == maxCm && c == pct) return true;
    return H.rangeSet(minCm, maxCm, pct);
}

static bool writePartner(const uint8_t mac[6], bool on) {
    uint8_t cur[6];
    const bool had = H.partnerGet && H.partnerGet(cur);
    const bool same = on ? (had && memcmp(cur, mac, 6) == 0) : !had;
    return same || H.partnerSet(mac, on);
}

// The name and the hotspot, changed: what is empty stays as it is. 0 = saved, else the HTTP code to answer with and why.
static int changeNet(const char *suffix, const char *ssid, const char *pass, bool backup, const char *&why) {
    boardnet::Network n = SAVED;
    if (suffix[0]) {
        if (!boardnet::validSuffix(suffix)) { why = "name: 1 to 8 letters a-z, digits or -"; return 400; }
        snprintf(n.name, sizeof(n.name), "detbmx-%s-%s", DETBMX_KIND, suffix);
    }
    if (ssid[0]) {
        if (!boardnet::validSsid(ssid)) { why = "hotspot name: 1 to 32 characters"; return 400; }
        if (!boardnet::validPass(pass)) { why = "hotspot password: 8 to 63 characters, or none"; return 400; }
        if (backup) {                                              // the hotspot used until now stays as the backup
            strncpy(n.ssid2, n.ssid, sizeof(n.ssid2) - 1);
            strncpy(n.pass2, n.pass, sizeof(n.pass2) - 1);
        } else {
            n.ssid2[0] = n.pass2[0] = '\0';
        }
        strncpy(n.ssid, ssid, sizeof(n.ssid) - 1);
        strncpy(n.pass, pass, sizeof(n.pass) - 1);
    }
    if (!boardnet::validNetwork(n, DETBMX_KIND)) { why = "not accepted"; return 400; }
    if (!saveNet(n)) { why = "could not save"; return 500; }
    SAVED = n;
    Serial.printf("[UPDATE] network saved: %s, hotspot %s\n", n.name, n.ssid);
    return 0;
}

static void handleLeave() {
    touch();
    if (uploading) return sendError(409, "a program is being received");
    sendJson(200, "{\"ok\":true}");
    restartAtMs = millis() + 600;          // after the answer has gone
}

// ---- the program ----

static void failUpload(const char *text) {
    if (uploadError[0]) return;            // the first reason is the one that counts
    snprintf(uploadError, sizeof(uploadError), "%s", text);
    Serial.printf("[UPDATE] refused: %s\n", text);
    Update.abort();
    show(Failed, 0);
}

// What this board can take from an update file besides the sleep time and the hotspot.
static uint8_t boardHas() {
    return (H.waitSet ? boardnet::HAS_WAIT : 0) | (H.rangeSet ? boardnet::HAS_RANGE : 0) | (H.partnerSet ? boardnet::HAS_PARTNER : 0);
}

// The program itself begins: judged by its size, its kind and (when it is known) its SHA-256 while it arrives.
static bool startProgram(size_t size, const uint8_t *sha) {
    const boardnet::Verdict v = check.begin(DETBMX_KIND, size, targetSlot->size, sha);
    if (v != boardnet::Verdict::Ok) { failUpload(boardnet::verdictText(v)); return false; }
    if (!Update.begin(size, U_FLASH)) { failUpload(Update.errorString()); return false; }
    programStarted = true;
    Serial.printf("[UPDATE] receiving %u bytes into %s%s\n", (unsigned)size, targetSlot->label, mode == Mode::Bundle ? " (an update file with settings)" : "");
    show(Receiving, 0);
    return true;
}

static void listAdd(char *list, size_t cap, const char *word) {
    const size_t at = strlen(list);
    snprintf(list + at, cap - at, "%s%s", at ? "," : "", word);
}

// The settings of an update file, written once its program is in place. What fails is named; the program stays installed.
static void applyFileSettings(const boardnet::FileSettings &f) {
    appliedList[0] = failedList[0] = newName[0] = '\0';
    const auto done = [](bool ok, const char *word) {
        if (ok) listAdd(appliedList, sizeof(appliedList), word); else listAdd(failedList, sizeof(failedList), word);
    };
    if (f.sleep) done(writeSleep(f.sleepMinutes), "sleep");
    if (f.wait && H.waitSet) done(writeWait(f.waitMinMs, f.waitMaxMs), "wait");
    if (f.range && H.rangeSet) done(writeRange(f.rangeMinCm, f.rangeMaxCm, f.rangePct), "range");
    if (f.partner && H.partnerSet) done(writePartner(f.partnerMac, f.partnerOn), "partner");
    if (f.net) {
        const char *why = "";
        const bool ok = changeNet(f.suffix, f.ssid, f.pass, f.backup, why) == 0;
        done(ok, "net");
        if (ok) snprintf(newName, sizeof(newName), "%s", SAVED.name);
    }
    Serial.printf("[UPDATE] settings of the file: saved \"%s\", not saved \"%s\"\n", appliedList, failedList);
}

// The bytes of the program that came with this piece. In an update file the header comes first.
static void takeProgram(const uint8_t *p, size_t n) {
    if (n == 0 || uploadError[0]) return;
    const boardnet::Verdict v = check.feed(p, n);
    if (v != boardnet::Verdict::Ok) return failUpload(boardnet::verdictText(v));
    if (Update.write(const_cast<uint8_t *>(p), n) != n) return failUpload(Update.errorString());
    const int now = (int)(100ULL * check.received() / (check.total() ? check.total() : 1));
    if (now != percent) { percent = now; if (now % 5 == 0) show(Receiving, now); }
}

static void onProgramPiece() {
    HTTPRaw &raw = srv->raw();
    touch();
    if (raw.status == RAW_START) {
        uploading = true;
        uploadOk = false;
        uploadError[0] = '\0';
        appliedList[0] = failedList[0] = newName[0] = '\0';
        percent = 0;
        mode = Mode::Unknown;
        programStarted = false;
        fileSettings = boardnet::FileSettings();
        targetSlot = esp_ota_get_next_update_partition(nullptr);
        fileTotal = (size_t)srv->clientContentLength();
        // The web server does not read the arguments of a raw upload, so the checksum comes in a header.
        const String shaText = srv->header("X-Sha256");
        plainHaveSha = shaText.length() > 0 && boardnet::parseSha256(shaText.c_str(), plainSha);
        if (shaText.length() > 0 && !plainHaveSha) return failUpload("the checksum of the program is not valid");
        if (!targetSlot) return failUpload("this microcontroller has no second program slot (install it once by USB)");
        if (H.batteryLow && H.batteryLow()) return failUpload("the battery is too low to update safely");
    } else if (raw.status == RAW_WRITE) {
        if (uploadError[0]) return;        // the rest of a refused file is read and dropped
        const uint8_t *p = raw.buf;
        size_t n = raw.currentSize;
        if (mode == Mode::Unknown && n > 0) {
            if (boardnet::isBundleStart(p[0])) {
                mode = Mode::Bundle;
                const boardnet::BundleVerdict v = bundle.begin(DETBMX_KIND, boardHas(), fileTotal);
                if (v != boardnet::BundleVerdict::Ok) return failUpload(boardnet::bundleVerdictText(v));
            } else {
                mode = Mode::Plain;
                if (!startProgram(fileTotal, plainHaveSha ? plainSha : nullptr)) return;
            }
        }
        if (mode == Mode::Bundle && !bundle.done()) {
            size_t used = 0;
            const boardnet::BundleVerdict v = bundle.feed(p, n, used);
            if (v != boardnet::BundleVerdict::Ok && v != boardnet::BundleVerdict::NeedMore) return failUpload(boardnet::bundleVerdictText(v));
            p += used;
            n -= used;
            if (bundle.done()) {
                fileSettings = bundle.settings();
                uint8_t own[6];
                esp_read_mac(own, ESP_MAC_WIFI_STA);
                if (fileSettings.partner && fileSettings.partnerOn && memcmp(fileSettings.partnerMac, own, 6) == 0)
                    return failUpload("the partner address in the file is this microcontroller's own address");
                if (!startProgram(bundle.programSize(), bundle.programSha())) return;
            }
        }
        if (programStarted) takeProgram(p, n);
    } else if (raw.status == RAW_END) {
        if (uploadError[0]) return;
        if (mode == Mode::Bundle && !bundle.done()) return failUpload(boardnet::bundleVerdictText(boardnet::BundleVerdict::NeedMore));
        if (!programStarted) return failUpload("the program did not arrive");
        const boardnet::Verdict v = check.finish();
        if (v != boardnet::Verdict::Ok) return failUpload(boardnet::verdictText(v));
        if (!Update.end(true)) return failUpload(Update.errorString());
        Serial.println("[UPDATE] program written and checked");
        if (mode == Mode::Bundle) applyFileSettings(fileSettings);       // only now: a file that fails any check changes nothing
        uploadOk = true;
    } else if (raw.status == RAW_ABORTED) {
        failUpload("the connection broke while the program was arriving");
    }
}

static void onProgramDone() {
    touch();
    uploading = false;
    if (uploadOk) {
        show(Done, 100);
        String j = "{\"ok\":true";
        if (mode == Mode::Bundle) {
            j += String(",\"applied\":\"") + appliedList + "\",\"failed\":\"" + failedList + "\"";
            if (newName[0]) j += String(",\"name\":\"") + newName + "\"";
        }
        j += "}";
        sendJson(200, j);
        restartAtMs = millis() + 900;
    } else {
        sendError(400, uploadError[0] ? uploadError : "the program did not arrive");
    }
}

// ---------------------------------------------------------------------------
// Joining the hotspot and serving
// ---------------------------------------------------------------------------

// The radio's transmit power, in steps of 0.25 dBm (include/radio.h). The chip starts at about 20 dBm, and boards of this kit
// do not all work there: on the timer boards nothing got through above 8.5 dBm (measured on 2026-12-13), and one gate
// controller board sent badly at 8.5 dBm and well at 5 and from 13. A board that cannot send at full power still hears the
// hotspot (a scan only listens) but its request to join never arrives, which looks like "the light does not connect".
// So the radio is set before the scan, and a join that fails is tried again at the next power on the list in board_net.h.
// The power that worked is kept ("txp" in the board's settings) and tried first from then on.
static_assert(boardnet::TX_LADDER[0] == RADIO_TX_POWER && boardnet::TX_LADDER[1] == RADIO_TX_POWER_GATE,
              "board_net.h's list of transmit powers starts with the two of radio.h");
static const size_t POWER_COUNT = boardnet::TX_COUNT;
static int8_t       powerOrder[POWER_COUNT];       // the powers in the order to try them
static volatile int lastReason = 0;                // why the last attempt to join failed (WIFI_REASON_*), 0 = it has not

static void onWifiEvent(arduino_event_id_t, arduino_event_info_t info) {
    if (info.wifi_sta_disconnected.reason != WIFI_REASON_ASSOC_LEAVE) lastReason = info.wifi_sta_disconnected.reason;   // leaving on purpose is not a failure
}

static void orderPowers() {
    int8_t kept = 0;
    Preferences p;
    if (p.begin("bmx-net", true)) { kept = p.getChar("txp", 0); p.end(); }
    boardnet::txPowerOrder(DETBMX_KIND, kept, powerOrder);
}

static void rememberPower(int8_t power) {
    Preferences p;
    if (!p.begin("bmx-net", false)) return;
    if (p.getChar("txp", 0) != power) p.putChar("txp", power);
    p.end();
}

static void setPower(int8_t power) {
    const esp_err_t err = esp_wifi_set_max_tx_power(power);
    int8_t now = 0;
    esp_wifi_get_max_tx_power(&now);
    if (err != ESP_OK) Serial.printf("[UPDATE] could not set the transmit power to %.1f dBm (error %d); it is %.1f dBm\n", power * 0.25f, (int)err, now * 0.25f);
}

static bool visible(const char *ssid) {
    const int n = WiFi.scanNetworks(false, false, false, SCAN_CHANNEL_MS, 0, ssid);
    if (n > 0) Serial.printf("[UPDATE] hotspot \"%s\" found: signal %d dBm, channel %d\n", ssid, (int)WiFi.RSSI(0), (int)WiFi.channel(0));
    else Serial.printf("[UPDATE] hotspot \"%s\" not found (scan result %d)\n", ssid, n);
    WiFi.scanDelete();
    return n > 0;
}

// One hotspot, at one power after the other until one of them gets the board on. A wrong password ends it at once.
static bool joinOne(const char *ssid, const char *pass, uint32_t &budgetStart) {
    for (size_t i = 0; i < POWER_COUNT; i++) {
        if (i && millis() - budgetStart > JOIN_ALL_MS) break;
        lastReason = 0;
        WiFi.setAutoReconnect(false);          // one attempt at a time: a failure is reported, not retried behind our back
        WiFi.disconnect(false);                // not "true": that would stop the radio and with it the power set below
        setPower(powerOrder[i]);
        int8_t power = 0;
        esp_wifi_get_max_tx_power(&power);
        Serial.printf("[UPDATE] joining hotspot \"%s\" at %.1f dBm\n", ssid, power * 0.25f);
        WiFi.begin(ssid, pass[0] ? pass : nullptr);
        const uint32_t start = millis();
        while (WiFi.status() != WL_CONNECTED && millis() - start < JOIN_MS) {
            if (lastReason || WiFi.status() == WL_CONNECT_FAILED) break;
            delay(50);
        }
        if (WiFi.status() == WL_CONNECTED) {
            WiFi.setAutoReconnect(true);       // a hotspot that drops for a moment is joined again
            rememberPower(powerOrder[i]);
            Serial.printf("[UPDATE] joined at %.1f dBm, signal %d dBm\n", power * 0.25f, (int)WiFi.RSSI());
            return true;
        }
        const int reason = lastReason;
        Serial.printf("[UPDATE] not joined at %.1f dBm: %s\n", power * 0.25f,
                      reason ? WiFi.disconnectReasonName((wifi_err_reason_t)reason) : "no answer in time");
        if (reason == WIFI_REASON_AUTH_FAIL) { Serial.println("[UPDATE] the hotspot refused the password"); break; }
    }
    return false;
}

static void runServer() {
    if (MDNS.begin(NET.name)) MDNS.addService("http", "tcp", 80);
    srv = new WebServer(80);
    srv->on("/", HTTP_GET, handleRoot);
    srv->on("/api/status", HTTP_GET, handleStatus);
    srv->on("/api/leave", HTTP_POST, handleLeave);
    srv->on("/api/update", HTTP_POST, onProgramDone, onProgramPiece);
    srv->onNotFound([]() { srv->send(404, "text/plain", "not found"); });
    static const char *headers[] = {"X-Sha256"};
    srv->collectHeaders(headers, 1);
    srv->begin();

    Serial.printf("[UPDATE] update mode: http://%s.local or http://%s  (this board is paused until you press Finish)\n",
                  NET.name, WiFi.localIP().toString().c_str());
    show(Joined, 0);
    touch();
    uint32_t heldSince = 0, lostSince = 0, shownAt = 0;
    while (true) {
        srv->handleClient();
        if (H.tick) H.tick();
        const uint32_t now = millis();
        if (restartAtMs && (int32_t)(now - restartAtMs) >= 0) restartNormal(uploadOk ? "program installed" : "finished");
        if (!uploading) {
            if (now - lastRequestMs > IDLE_LEAVE_MS) restartNormal("nobody used the page for 10 minutes");
            if (H.leaveRequested && H.leaveRequested()) {
                if (!heldSince) heldSince = now;
                else if (now - heldSince >= PEDAL_LEAVE_MS) restartNormal("pedal or button held");
            } else {
                heldSince = 0;
            }
            if (WiFi.status() != WL_CONNECTED) {
                if (!lostSince) lostSince = now;
                else if (now - lostSince > 60000) restartNormal("the hotspot was lost");
            } else {
                lostSince = 0;
            }
        }
        if (uploading && now - shownAt > 1000) { shownAt = now; show(uploadOk ? Done : Receiving, percent); }
        delay(2);
    }
}

void begin(const Hooks &hooks) {
    H = hooks;
    const esp_partition_t *running = esp_ota_get_running_partition();
    esp_ota_img_states_t state;
    confirmPending = running && esp_ota_get_state_partition(running, &state) == ESP_OK && state == ESP_OTA_IMG_PENDING_VERIFY;
    Serial.printf("[UPDATE] %s%s\n", MARKER, confirmPending ? " (new program, not kept yet)" : "");

    Preferences p;
    bool skip = false;
    if (p.begin("bmx-net", false)) { skip = p.getBool("skip", false); if (skip) p.remove("skip"); p.end(); }
    if (skip) { Serial.println("[UPDATE] update mode is not offered this time"); return; }
    if (confirmPending) return;            // a new program first proves itself; update mode is for the next start
    boardnet::clear(NET);
    if (!loadNet(NET)) { Serial.println("[UPDATE] no network set at install: no update mode"); return; }
    SAVED = NET;
    if (H.leaveRequested && H.leaveRequested()) { Serial.println("[UPDATE] pedal or button held at power-on: no update mode"); return; }

    show(Searching, 0);
    orderPowers();
    WiFi.persistent(false);
    WiFi.setSleep(false);
    WiFi.setHostname(NET.name);
    WiFi.onEvent(onWifiEvent, ARDUINO_EVENT_WIFI_STA_DISCONNECTED);
    WiFi.mode(WIFI_STA);
    setPower(powerOrder[0]);               // before the first thing the radio sends, the scan's probe requests
    const bool first = visible(NET.ssid);
    const bool second = NET.ssid2[0] && visible(NET.ssid2);
    bool joined = false;
    uint32_t budgetStart = millis();
    if (first) joined = joinOne(NET.ssid, NET.pass, budgetStart);
    if (!joined && (second || (first && NET.ssid2[0]))) { budgetStart = millis(); joined = joinOne(NET.ssid2, NET.pass2, budgetStart); }
    if (!joined) {
        if (first || second) {
            Serial.println("[UPDATE] the hotspot is there but the board could not join it (password? signal?): normal start");
            show(Failed, 0);                  // "Err", red rings or a beep for a moment: the board said so itself
            delay(1200);
        } else {
            Serial.println("[UPDATE] no hotspot in range: normal start");
        }
        WiFi.disconnect(true);
        WiFi.mode(WIFI_OFF);
        delay(50);
        return;
    }
    runServer();
}

void confirm() {
    if (!confirmPending || millis() < CONFIRM_AFTER_MS) return;
    confirmPending = false;
    if (esp_ota_mark_app_valid_cancel_rollback() == ESP_OK) Serial.println("[UPDATE] the new program works: kept");
}

}  // namespace boardupdate
