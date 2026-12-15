#pragma once

#include "core/Config.h"
#include "core/Db.h"

#include <crow.h>
#include <pqxx/pqxx>

#include <chrono>
#include <deque>
#include <map>
#include <mutex>
#include <string>

namespace dict::auth {

inline constexpr long long kAccessTtlSec = 15 * 60;
// Long-lived: the site is used from a phone, also offline; a session is refreshed (and extended) on every use.
inline constexpr long long kRefreshTtlSec = 180LL * 24 * 3600;
inline const std::string kAccessCookie = "dict_at";
inline const std::string kRefreshCookie = "dict_rt";
inline const std::string kAccessPath = "/api";
inline const std::string kRefreshPath = "/api/v1/auth";

struct Principal {
    std::string userId;
    std::string sessionId;
};

// Reads the access cookie, verifies it, and checks the session and user are still active. Throws HttpError 401/403.
Principal authenticate(const crow::request& req, const Config& config, DbPool& pool);

struct IssuedSession {
    std::string sessionId;
    std::string accessToken;
    std::string refreshToken;
};
IssuedSession createSession(pqxx::work& tx, const std::string& userId, const Config& config, const std::string& userAgent, const std::string& ip);
std::string issueAccessToken(const std::string& userId, const std::string& sessionId, const Config& config);
void attachSessionCookies(crow::response& res, const IssuedSession& s, const Config& config);
void clearSessionCookies(crow::response& res, const Config& config);

// Limits failed logins per (ip, email): 5 attempts per 15 minutes.
class LoginLimiter {
public:
    bool allowed(const std::string& key);
    void failed(const std::string& key);
    void succeeded(const std::string& key);

private:
    std::mutex mutex_;
    std::map<std::string, std::deque<std::chrono::steady_clock::time_point>> failures_;
};

long long nowUnix();

} // namespace dict::auth
