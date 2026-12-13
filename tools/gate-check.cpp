// Runs a script of calls against the REAL lib/gate_protocol headers and prints what they answer, one line per call.
// tools/gate-test.js runs the same script against the JavaScript port in docs/assets/gate-core.js and compares the
// lines, so the website's simulator cannot drift away from the firmware's message formats and start logic.
//
//   c++ -std=c++17 -Ilib/gate_protocol tools/gate-check.cpp -o /tmp/gate-check && /tmp/gate-check < tools/gate-scenarios.txt
//
// Script lines (hex ids, decimal numbers; "now" is the millis() value passed in). A controller prints what it does:
// "<name> send ...", "<name> play ...", "<name> magnet hold|release", "<name> light", "<name> log ...".
//   new <name> <id> <soundOk 0|1> <now>     a RunController with this id, begun at <now>
//   pedal <name> <down 0|1> <now>           pedal
//   line <name> <now> <text>                line (one RS-485 line)
//   byte <name> <now>                       heardByte
//   update <name> <now>                     update
//   tick <name> <from> <to> <step>          update at every step from <from> to <to>
//   sound <name> <playing 0|1>              what soundPlaying() answers
//   random <name> <ms>                      what randomMs() answers (held inside the range asked for)
//   state <name> <now>                      phase, role, connected, following
//   fmt role <id> <role> <claim> | fmt run <id> <run> <step>
//   parse <text>                            parseRole or parseRun
//   lightgo <text>                          isLightGo (whole text, no terminating NUL)
//   lightstatus <deciVolts> <level> [state] formatLightStatus
//   lightcheck                              formatLightCheck
//   lightparse <text>                       parseLight
//   gauge <mV> <emptyMV> <fullMV>           gaugeLeds
//   view new|begin|own|ctrl|check|frame|checking <name> ...   a LightView (see the ops in tools/gate-scenarios.txt)
//   # ...                                   comment, printed as it is so the two outputs line up
#include <gate_protocol.h>
#include <gate_run.h>
#include <light_view.h>

#include <cstdio>
#include <iostream>
#include <map>
#include <memory>
#include <sstream>
#include <string>

struct Board final : gate::RunIo {
    std::string name;
    gate::RunController run{*this};
    bool playing = false;
    uint32_t random = 4000;
    explicit Board(const std::string &n) : name(n) {}
    void send(const char *line) override { std::printf("%s send %s\n", name.c_str(), line); }
    void play(gate::Sound s) override {
        static const char *names[] = {"none", "ready", "go", "master", "slave"};
        std::printf("%s play %s\n", name.c_str(), names[(int)s]);
    }
    bool soundPlaying() override { return playing; }
    void magnet(bool hold) override { std::printf("%s magnet %s\n", name.c_str(), hold ? "hold" : "release"); }
    void lightGo() override { std::printf("%s light\n", name.c_str()); }
    uint32_t randomMs(uint32_t lo, uint32_t hi) override { return random < lo ? lo : random > hi ? hi : random; }
    void log(const char *text) override { std::printf("%s log %s\n", name.c_str(), text); }
};

int main() {
    std::map<std::string, std::unique_ptr<Board>> boards;
    std::map<std::string, gate::LightView> views;
    std::string line;
    while (std::getline(std::cin, line)) {
        if (!line.empty() && line.back() == '\r') line.pop_back();
        if (line.empty() || line[0] == '#') { std::puts(line.c_str()); continue; }
        std::istringstream in(line);
        std::string op, name;
        in >> op;

        if (op == "new") {
            std::string id; unsigned sound; unsigned long now;
            in >> name >> id >> sound >> now;
            boards[name] = std::make_unique<Board>(name);
            boards[name]->run.begin((uint32_t)std::stoul(id, nullptr, 16), sound != 0, gate::RunTiming{}, (uint32_t)now);
        } else if (op == "pedal") {
            unsigned down; unsigned long now; in >> name >> down >> now;
            boards.at(name)->run.pedal(down != 0, (uint32_t)now);
        } else if (op == "line") {
            unsigned long now; std::string text; in >> name >> now >> text;
            boards.at(name)->run.line(text.c_str(), (uint32_t)now);
        } else if (op == "byte") {
            unsigned long now; in >> name >> now;
            boards.at(name)->run.heardByte((uint32_t)now);
        } else if (op == "update") {
            unsigned long now; in >> name >> now;
            boards.at(name)->run.update((uint32_t)now);
        } else if (op == "tick") {
            unsigned long from, to, step; in >> name >> from >> to >> step;
            for (unsigned long t = from; t <= to; t += step) boards.at(name)->run.update((uint32_t)t);
        } else if (op == "sound") {
            unsigned playing; in >> name >> playing;
            boards.at(name)->playing = playing != 0;
        } else if (op == "random") {
            unsigned long ms; in >> name >> ms;
            boards.at(name)->random = (uint32_t)ms;
        } else if (op == "state") {
            unsigned long now; in >> name >> now;
            static const char *phases[] = {"idle", "ready", "wait", "go", "dropped"};
            gate::RunController &c = boards.at(name)->run;
            std::printf("state %s %s role=%d connected=%d following=%d\n", name.c_str(), phases[(int)c.phase()],
                        (int)c.role(), c.connected((uint32_t)now), c.following());
        } else if (op == "fmt") {
            std::string what, id; unsigned long x = 0, y = 0; in >> what >> id >> x >> y;
            char out[gate::MAX_MESSAGE];
            uint32_t from = (uint32_t)std::stoul(id, nullptr, 16);
            if (what == "role") gate::formatRole(out, sizeof out, from, (gate::BusRole)x, (uint32_t)y);
            else gate::formatRun(out, sizeof out, from, (uint16_t)x, (gate::RunStep)y);
            std::printf("fmt %s\n", out);
        } else if (op == "parse") {
            std::string text = line.size() > 6 ? line.substr(6) : "";
            gate::RoleMessage role; gate::RunMessage run;
            if (gate::parseRole(text.c_str(), role)) {
                std::printf("parse role from=%08lx role=%d claim=%lu\n", (unsigned long)role.from, (int)role.role, (unsigned long)role.claim);
            } else if (gate::parseRun(text.c_str(), run)) {
                std::printf("parse run from=%08lx run=%u step=%d\n", (unsigned long)run.from, (unsigned)run.run, (int)run.step);
            } else {
                std::puts("parse invalid");
            }
        } else if (op == "lightgo") {
            std::string text = line.size() > 8 ? line.substr(8) : "";
            std::printf("lightgo %d\n", gate::isLightGo((const uint8_t *)text.data(), text.size()));
        } else if (op == "lightstatus") {
            unsigned dv, level, state = 0; in >> dv >> level >> state;
            char out[gate::MAX_MESSAGE]; gate::formatLightStatus(out, sizeof out, dv, level, (gate::GateState)state);
            std::printf("lightstatus %s\n", out);
        } else if (op == "lightcheck") {
            char out[gate::MAX_MESSAGE]; gate::formatLightCheck(out, sizeof out);
            std::printf("lightcheck %s\n", out);
        } else if (op == "lightparse") {
            std::string text = line.size() > 11 ? line.substr(11) : "";
            gate::LightMessage m;
            if (!gate::parseLight((const uint8_t *)text.data(), text.size(), m)) { std::puts("lightparse invalid"); continue; }
            const char *kind = m.kind == gate::LightKind::Go ? "Go" : m.kind == gate::LightKind::Check ? "Check" : "Ping";
            std::printf("lightparse %s dv=%u level=%u", kind, (unsigned)m.deciVolts, (unsigned)m.level);
            if (m.state != gate::GateState::Unknown) std::printf(" state=%u", (unsigned)m.state);
            std::printf("\n");
        } else if (op == "gauge") {
            int mv, e, f; in >> mv >> e >> f;
            std::printf("gauge %u\n", (unsigned)gate::gaugeLeds(mv, e, f));
        } else if (op == "view") {
            std::string sub; in >> sub >> name;
            gate::LightView &v = views[name];
            if (sub == "new") { v = gate::LightView(); }
            else if (sub == "begin") { unsigned long now; int e, f; in >> now >> e >> f; v.begin((uint32_t)now, e, f); }
            else if (sub == "own") { unsigned level; int mv; in >> level >> mv; v.setOwn((BatteryLevel)level, mv); }
            else if (sub == "ctrl") {
                unsigned long now; unsigned dv, level, state = 0; in >> now >> dv >> level >> state;
                v.setController((uint32_t)now, dv, level, (gate::GateState)state);
            }
            else if (sub == "check") { unsigned long now; in >> now; v.requestCheck((uint32_t)now); }
            else if (sub == "checking") { unsigned long now; in >> now; std::printf("checking %s %lu %d\n", name.c_str(), now, v.checking((uint32_t)now)); }
            else if (sub == "frame") {
                unsigned long now; in >> now;
                static const char *tint[] = {"off", "green", "yellow", "red", "purple", "white", "blue", "cyan"};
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
