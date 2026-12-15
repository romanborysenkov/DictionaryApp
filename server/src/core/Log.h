#pragma once

#include <chrono>
#include <cstdio>
#include <ctime>
#include <mutex>
#include <string_view>

// Minimal thread-safe logger: "2026-10-03 21:15:02.123 INFO  [migrator] message".
namespace dict::log {

enum class Level { Debug, Info, Warn, Error };

inline Level& threshold()
{
    static Level level = Level::Info;
    return level;
}

inline void write(Level level, std::string_view tag, std::string_view message)
{
    if (level < threshold())
        return;
    static std::mutex mutex;
    static constexpr const char* names[] = {"DEBUG", "INFO ", "WARN ", "ERROR"};

    const auto now = std::chrono::system_clock::now();
    const auto secs = std::chrono::system_clock::to_time_t(now);
    const auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(now.time_since_epoch()).count() % 1000;
    std::tm tm{};
    localtime_r(&secs, &tm);
    char stamp[32];
    std::strftime(stamp, sizeof stamp, "%Y-%m-%d %H:%M:%S", &tm);

    std::lock_guard lock(mutex);
    std::FILE* out = level >= Level::Warn ? stderr : stdout;
    std::fprintf(out, "%s.%03lld %s [%.*s] %.*s\n", stamp, static_cast<long long>(ms), names[static_cast<int>(level)],
                 static_cast<int>(tag.size()), tag.data(), static_cast<int>(message.size()), message.data());
    std::fflush(out);
}

inline void debug(std::string_view tag, std::string_view m) { write(Level::Debug, tag, m); }
inline void info(std::string_view tag, std::string_view m) { write(Level::Info, tag, m); }
inline void warn(std::string_view tag, std::string_view m) { write(Level::Warn, tag, m); }
inline void error(std::string_view tag, std::string_view m) { write(Level::Error, tag, m); }

} // namespace dict::log
