// Runs a script of calls against the REAL lib/gate_protocol headers and prints what they answer, one line per call.
// tools/gate-test.js runs the same script against the JavaScript port in docs/assets/gate-core.js and compares the
// lines, so the website's simulator cannot drift away from the firmware's message formats and start logic.
//
//   c++ -std=c++17 -Ilib/gate_protocol tools/gate-check.cpp -o /tmp/gate-check && /tmp/gate-check < tools/gate-scenarios.txt
//
// Script lines (hex ids, decimal numbers; "now" is the millis() value passed in):
//   new <name> <id>                         a StartCoordinator with this id
//   master <name> <nonce> <delay> <now>     beginAsMaster
//   start <name> <from> <nonce> <delay> <canYield 0|1> <now>    onStart
//   ack <name> <from> <nonce>               onAck
//   resend <name> <now>                     shouldResend
//   finish <name>                           finish
//   role <name>                             role
//   parse <text>                            parseBus
//   fmt presence <id> | fmt start <id> <delay> <nonce> | fmt ack <id> <nonce>
//   lightgo <text>                          isLightGo (whole text, no terminating NUL)
//   lightstatus <deciVolts> <level>         formatLightStatus
//   lightcheck                              formatLightCheck
//   lightparse <text>                       parseLight
//   gauge <mV> <emptyMV> <fullMV>           gaugeLeds
//   view new|begin|own|ctrl|check|frame|checking <name> ...   a LightView (see the ops in tools/gate-scenarios.txt)
//   # ...                                   comment, printed as it is so the two outputs line up
#include <gate_protocol.h>
#include <light_view.h>
#include <start_coordinator.h>

#include <cstdio>
#include <iostream>
#include <map>
#include <sstream>
#include <string>

using gate::StartCoordinator;

int main() {
    std::map<std::string, StartCoordinator> coordinators;
    std::map<std::string, gate::LightView> views;
    std::string line;
    while (std::getline(std::cin, line)) {
        if (!line.empty() && line.back() == '\r') line.pop_back();
        if (line.empty() || line[0] == '#') { std::puts(line.c_str()); continue; }
        std::istringstream in(line);
        std::string op;
        in >> op;

        if (op == "new") {
            std::string name, id;
            in >> name >> id;
            coordinators[name] = StartCoordinator((uint32_t)std::stoul(id, nullptr, 16));
        } else if (op == "master") {
            std::string name; unsigned long nonce, delay, now;
            in >> name >> nonce >> delay >> now;
            bool ok = coordinators[name].beginAsMaster((uint16_t)nonce, (uint32_t)delay, (uint32_t)now);
            std::printf("master %s %s\n", name.c_str(), ok ? "ok" : "no");
        } else if (op == "start") {
            std::string name, from; unsigned long nonce, delay, yield, now;
            in >> name >> from >> nonce >> delay >> yield >> now;
            auto d = coordinators[name].onStart((uint32_t)std::stoul(from, nullptr, 16), (uint16_t)nonce, (uint32_t)delay, yield != 0, (uint32_t)now);
            std::printf("start %s begin=%d delay=%lu ack=%d nonce=%u\n", name.c_str(), d.beginRun, (unsigned long)d.delayMs, d.sendAck, (unsigned)d.ackNonce);
        } else if (op == "ack") {
            std::string name, from; unsigned long nonce;
            in >> name >> from >> nonce;
            coordinators[name].onAck((uint32_t)std::stoul(from, nullptr, 16), (uint16_t)nonce);
            std::printf("ack %s acked=%d\n", name.c_str(), coordinators[name].acked());
        } else if (op == "resend") {
            std::string name; unsigned long now;
            in >> name >> now;
            bool r = coordinators[name].shouldResend((uint32_t)now);
            std::printf("resend %s %d sends=%u\n", name.c_str(), r, (unsigned)coordinators[name].sends());
        } else if (op == "finish") {
            std::string name;
            in >> name;
            coordinators[name].finish();
            std::printf("finish %s role=%d\n", name.c_str(), (int)coordinators[name].role());
        } else if (op == "role") {
            std::string name;
            in >> name;
            std::printf("role %s %d\n", name.c_str(), (int)coordinators[name].role());
        } else if (op == "parse") {
            std::string text = line.size() > 6 ? line.substr(6) : "";
            gate::BusMessage m;
            if (!gate::parseBus(text.c_str(), m)) { std::puts("parse invalid"); continue; }
            const char *kind = m.kind == gate::BusKind::Presence ? "Presence" : m.kind == gate::BusKind::Start ? "Start" : "Ack";
            std::printf("parse %s from=%08lx delay=%lu nonce=%u\n", kind, (unsigned long)m.from, (unsigned long)m.delayMs, (unsigned)m.nonce);
        } else if (op == "fmt") {
            std::string what; in >> what;
            char out[gate::MAX_MESSAGE];
            std::string id; unsigned long delay = 0, nonce = 0;
            if (what == "presence") { in >> id; gate::formatPresence(out, sizeof out, (uint32_t)std::stoul(id, nullptr, 16)); }
            else if (what == "start") { in >> id >> delay >> nonce; gate::formatStart(out, sizeof out, (uint32_t)std::stoul(id, nullptr, 16), (uint32_t)delay, (uint16_t)nonce); }
            else { in >> id >> nonce; gate::formatAck(out, sizeof out, (uint32_t)std::stoul(id, nullptr, 16), (uint16_t)nonce); }
            std::printf("fmt %s\n", out);
        } else if (op == "lightgo") {
            std::string text = line.size() > 8 ? line.substr(8) : "";
            std::printf("lightgo %d\n", gate::isLightGo((const uint8_t *)text.data(), text.size()));
        } else if (op == "lightstatus") {
            unsigned dv, level; in >> dv >> level;
            char out[gate::MAX_MESSAGE]; gate::formatLightStatus(out, sizeof out, dv, level);
            std::printf("lightstatus %s\n", out);
        } else if (op == "lightcheck") {
            char out[gate::MAX_MESSAGE]; gate::formatLightCheck(out, sizeof out);
            std::printf("lightcheck %s\n", out);
        } else if (op == "lightparse") {
            std::string text = line.size() > 11 ? line.substr(11) : "";
            gate::LightMessage m;
            if (!gate::parseLight((const uint8_t *)text.data(), text.size(), m)) { std::puts("lightparse invalid"); continue; }
            const char *kind = m.kind == gate::LightKind::Go ? "Go" : m.kind == gate::LightKind::Check ? "Check" : "Ping";
            std::printf("lightparse %s dv=%u level=%u\n", kind, (unsigned)m.deciVolts, (unsigned)m.level);
        } else if (op == "gauge") {
            int mv, e, f; in >> mv >> e >> f;
            std::printf("gauge %u\n", (unsigned)gate::gaugeLeds(mv, e, f));
        } else if (op == "view") {
            std::string sub, name; in >> sub >> name;
            gate::LightView &v = views[name];
            if (sub == "new") { v = gate::LightView(); }
            else if (sub == "begin") { unsigned long now; int e, f; in >> now >> e >> f; v.begin((uint32_t)now, e, f); }
            else if (sub == "own") { unsigned level; int mv; in >> level >> mv; v.setOwn((BatteryLevel)level, mv); }
            else if (sub == "ctrl") { unsigned long now; unsigned dv, level; in >> now >> dv >> level; v.setController((uint32_t)now, dv, level); }
            else if (sub == "check") { unsigned long now; in >> now; v.requestCheck((uint32_t)now); }
            else if (sub == "checking") { unsigned long now; in >> now; std::printf("checking %s %lu %d\n", name.c_str(), now, v.checking((uint32_t)now)); }
            else if (sub == "frame") {
                unsigned long now; in >> now;
                static const char *tint[] = {"off", "green", "yellow", "red", "purple"};
                gate::View f = v.frame((uint32_t)now);
                std::printf("frame %s %lu", name.c_str(), now);
                for (const auto &r : f.ring) std::printf(" %s:%u", tint[(int)r.tint], (unsigned)r.leds);
                std::printf("\n");
            }
        } else {
            std::printf("unknown op: %s\n", op.c_str());
            return 1;
        }
    }
    return 0;
}
