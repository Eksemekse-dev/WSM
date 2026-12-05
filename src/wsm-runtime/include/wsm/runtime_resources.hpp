#pragma once
// How much memory and how many processor cores the user may give macOS.
#include <algorithm>
#include <cstdint>
#include <sstream>
#include <string>

namespace wsm::runtime {
constexpr uint64_t kMinGuestMib = 4096;
constexpr uint32_t kMinGuestCpus = 2, kMaxGuestCpus = 16;

// Windows keeps at least 3 GB; whole gigabytes only.
inline uint64_t max_guest_mib(uint64_t host_mib) {
    const uint64_t spare = host_mib > 3072 ? host_mib - 3072 : 0;
    return std::max(kMinGuestMib, spare / 1024 * 1024);
}
// Two logical processors stay with Windows.
inline uint32_t max_guest_cpus(uint32_t host_cpus) {
    return std::clamp(host_cpus > 2 ? host_cpus - 2 : 0, kMinGuestCpus, kMaxGuestCpus);
}
// "<memory MiB> <cores>" from the settings page. False when malformed or out of range.
inline bool parse_resources(const std::string& body, uint64_t host_mib, uint32_t host_cpus,
                            uint64_t& mib, uint32_t& cpus) {
    std::istringstream in(body);
    long long m = 0, c = 0;
    std::string rest;
    if (!(in >> m >> c) || (in >> rest)) return false;
    if (m < static_cast<long long>(kMinGuestMib) || m > static_cast<long long>(max_guest_mib(host_mib)) || m % 1024) return false;
    if (c < kMinGuestCpus || c > static_cast<long long>(max_guest_cpus(host_cpus))) return false;
    mib = static_cast<uint64_t>(m);
    cpus = static_cast<uint32_t>(c);
    return true;
}
}  // namespace wsm::runtime
