#pragma once
// The full macOS desktop view in WSM Manager: request checks and input parsing.
#include <cctype>
#include <sstream>
#include <string>
#include <vector>

namespace wsm::runtime {

// These requests see and control all of macOS, so only WSM's own pages may make them:
// another web page open in a browser can reach 127.0.0.1 too.
inline bool local_ui_request(const std::string& request, bool require_origin) {
    std::istringstream lines(request.substr(0, request.find("\r\n\r\n")));
    std::string line, host, origin;
    std::getline(lines, line);  // request line
    while (std::getline(lines, line)) {
        const auto colon = line.find(':');
        if (colon == std::string::npos) continue;
        std::string name = line.substr(0, colon), value = line.substr(colon + 1);
        for (char& c : name) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
        while (!value.empty() && (value.front() == ' ' || value.front() == '\t')) value.erase(0, 1);
        while (!value.empty() && (value.back() == '\r' || value.back() == ' ')) value.pop_back();
        if (name == "host") host = value;
        if (name == "origin") origin = value;
    }
    if (host != "127.0.0.1:17421" && host != "localhost:17421") return false;
    if (origin.empty()) return !require_origin;
    return origin == "http://" + host;
}

// One line of input from the page, as QEMU events in the form queue_events() takes
// ('M' = pointer move, 'E' = anything else). x and y are 0..32767 across the screen.
//   m x y | d x y button | u x y button | w x y up|down | k qcode 0|1
// Returns nothing for a malformed line.
inline std::vector<std::string> desktop_input_events(const std::string& line) {
    std::istringstream in(line);
    std::string kind;
    in >> kind;
    if (kind == "k") {
        std::string code;
        int down = -1;
        if (!(in >> code >> down) || (down != 0 && down != 1) || code.size() > 24) return {};
        for (char c : code)
            if (!std::isalnum(static_cast<unsigned char>(c)) && c != '_') return {};
        return {std::string("E{\"type\":\"key\",\"data\":{\"down\":") + (down ? "true" : "false") +
                ",\"key\":{\"type\":\"qcode\",\"data\":\"" + code + "\"}}}"};
    }
    int x = -1, y = -1;
    if (!(in >> x >> y) || x < 0 || y < 0 || x > 32767 || y > 32767) return {};
    const std::string move = "M{\"type\":\"abs\",\"data\":{\"axis\":\"x\",\"value\":" + std::to_string(x) +
                             "}},{\"type\":\"abs\",\"data\":{\"axis\":\"y\",\"value\":" + std::to_string(y) + "}}";
    if (kind == "m") return {move};
    const auto button = [](const std::string& name, bool down) {
        return std::string("{\"type\":\"btn\",\"data\":{\"down\":") + (down ? "true" : "false") +
               ",\"button\":\"" + name + "\"}}";
    };
    std::string what;
    in >> what;
    if (kind == "w") {
        if (what != "up" && what != "down") return {};
        const std::string wheel = "wheel-" + what;
        return {move, "E" + button(wheel, true) + "," + button(wheel, false)};
    }
    if ((kind != "d" && kind != "u") || (what != "left" && what != "right" && what != "middle")) return {};
    return {move, "E" + button(what, kind == "d")};
}

}  // namespace wsm::runtime
