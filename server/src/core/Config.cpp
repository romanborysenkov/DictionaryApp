#include "core/Config.h"

#include "core/Log.h"

#include <cstdlib>
#include <fstream>
#include <map>
#include <stdexcept>

namespace dict {
namespace {

std::string trim(const std::string& s)
{
    const auto b = s.find_first_not_of(" \t\r\n");
    if (b == std::string::npos)
        return {};
    const auto e = s.find_last_not_of(" \t\r\n");
    return s.substr(b, e - b + 1);
}

// KEY=VALUE lines; '#' comments; optional surrounding quotes.
std::map<std::string, std::string> readDotenv(const std::string& path)
{
    std::map<std::string, std::string> values;
    std::ifstream in(path);
    std::string line;
    while (std::getline(in, line)) {
        line = trim(line);
        if (line.empty() || line.front() == '#')
            continue;
        const auto eq = line.find('=');
        if (eq == std::string::npos)
            continue;
        auto value = trim(line.substr(eq + 1));
        if (value.size() >= 2 && (value.front() == '"' || value.front() == '\'') && value.back() == value.front())
            value = value.substr(1, value.size() - 2);
        values[trim(line.substr(0, eq))] = value;
    }
    return values;
}

} // namespace

Config Config::load(const std::string& dotenvPath)
{
    const auto file = readDotenv(dotenvPath);
    auto get = [&](const char* key) -> const std::string* {
        static thread_local std::string holder;
        if (const char* v = std::getenv(key)) {
            holder = v;
            return &holder;
        }
        const auto it = file.find(key);
        return it == file.end() ? nullptr : &it->second;
    };
    auto toInt = [](const std::string& key, const std::string& v) {
        try {
            return std::stoi(v);
        } catch (const std::exception&) {
            throw std::runtime_error("config: " + key + " must be an integer, got '" + v + "'");
        }
    };

    Config c;
    if (auto v = get("DICT_ENV")) c.env = *v;
    if (auto v = get("DICT_HTTP_BIND")) c.bindAddress = *v;
    if (auto v = get("DICT_HTTP_PORT")) c.httpPort = toInt("DICT_HTTP_PORT", *v);
    if (auto v = get("DICT_HTTP_THREADS")) c.httpThreads = toInt("DICT_HTTP_THREADS", *v);
    if (auto v = get("DICT_DB_URL")) c.databaseUrl = *v;
    if (auto v = get("DICT_DB_POOL")) c.dbPoolSize = toInt("DICT_DB_POOL", *v);
    if (auto v = get("DICT_MIGRATIONS_DIR")) c.migrationsDir = *v;
    if (auto v = get("DICT_AUTO_MIGRATE")) c.autoMigrate = (*v == "1" || *v == "true");
    if (auto v = get("DICT_STORAGE_DIR")) c.storageDir = *v;
    if (auto v = get("DICT_LOG_LEVEL")) c.logLevel = *v;
    if (auto v = get("DICT_JWT_SECRET")) c.jwtSecret = *v;
    if (auto v = get("DICT_PUBLIC_URL")) c.publicUrl = *v;
    if (auto v = get("DICT_GOOGLE_CLIENT_ID")) c.googleClientId = *v;
    if (auto v = get("DICT_VAPID_SUBJECT")) c.vapidSubject = *v;
    if (auto v = get("DICT_REMINDER_INTERVAL")) c.reminderIntervalSec = toInt("DICT_REMINDER_INTERVAL", *v);
    if (auto v = get("DICT_ALLOW_SIGNUP")) c.allowSignup = (*v == "1" || *v == "true");

    if (c.env == "prod" && c.jwtSecret.size() < 32)
        throw std::runtime_error("config: DICT_JWT_SECRET must be at least 32 characters in prod");
    if (c.dbPoolSize < 1)
        throw std::runtime_error("config: DICT_DB_POOL must be >= 1");
    return c;
}

} // namespace dict
