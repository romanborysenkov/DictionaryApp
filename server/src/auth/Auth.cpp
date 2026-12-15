#include "auth/Auth.h"

#include "auth/Jwt.h"
#include "core/Crypto.h"
#include "http/Api.h"

namespace dict::auth {

using http::HttpError;

long long nowUnix()
{
    return std::chrono::duration_cast<std::chrono::seconds>(std::chrono::system_clock::now().time_since_epoch()).count();
}

Principal authenticate(const crow::request& req, const Config& config, DbPool& pool)
{
    const auto token = http::cookie(req, kAccessCookie);
    if (token.empty())
        throw HttpError(401, "unauthenticated", "Потрібно увійти");
    const auto claims = verifyAccessToken(token, config.jwtSecret, nowUnix());
    if (!claims)
        throw HttpError(401, "unauthenticated", "Сесія завершилась — увійдіть знову");

    auto conn = pool.acquire();
    pqxx::read_transaction tx(*conn);
    const auto rows = tx.exec(
        "SELECT u.status FROM sessions s JOIN users u ON u.id = s.user_id "
        "WHERE s.id = $1 AND s.user_id = $2 AND s.revoked_at IS NULL AND s.expires_at > now()",
        pqxx::params{claims->sessionId, claims->userId});
    if (rows.empty())
        throw HttpError(401, "unauthenticated", "Сесію завершено — увійдіть знову");
    if (rows[0][0].as<std::string>() != "active")
        throw HttpError(403, "account_blocked", "Обліковий запис заблоковано");
    return {claims->userId, claims->sessionId};
}

std::string issueAccessToken(const std::string& userId, const std::string& sessionId, const Config& config)
{
    return signAccessToken({userId, sessionId, nowUnix() + kAccessTtlSec}, config.jwtSecret);
}

IssuedSession createSession(pqxx::work& tx, const std::string& userId, const Config& config, const std::string& userAgent, const std::string& ip)
{
    IssuedSession s;
    s.refreshToken = crypto::randomToken(32);
    s.sessionId = tx.exec("INSERT INTO sessions (user_id, token_hash, user_agent, ip, expires_at) "
                          "VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5)) RETURNING id",
                          pqxx::params{userId, crypto::sha256Hex(s.refreshToken), userAgent.substr(0, 300), ip, static_cast<double>(kRefreshTtlSec)})
                      .one_row()[0].as<std::string>();
    tx.exec("UPDATE users SET last_login_at = now() WHERE id = $1", pqxx::params{userId});
    s.accessToken = issueAccessToken(userId, s.sessionId, config);
    return s;
}

void attachSessionCookies(crow::response& res, const IssuedSession& s, const Config& config)
{
    const bool secure = config.env == "prod";
    http::setCookie(res, kAccessCookie, s.accessToken, kAccessPath, kAccessTtlSec, secure);
    http::setCookie(res, kRefreshCookie, s.refreshToken, kRefreshPath, kRefreshTtlSec, secure);
}

void clearSessionCookies(crow::response& res, const Config& config)
{
    const bool secure = config.env == "prod";
    http::clearCookie(res, kAccessCookie, kAccessPath, secure);
    http::clearCookie(res, kRefreshCookie, kRefreshPath, secure);
}

bool LoginLimiter::allowed(const std::string& key)
{
    std::lock_guard lock(mutex_);
    auto& q = failures_[key];
    const auto cutoff = std::chrono::steady_clock::now() - std::chrono::minutes(15);
    while (!q.empty() && q.front() < cutoff)
        q.pop_front();
    return q.size() < 5;
}

void LoginLimiter::failed(const std::string& key)
{
    std::lock_guard lock(mutex_);
    failures_[key].push_back(std::chrono::steady_clock::now());
}

void LoginLimiter::succeeded(const std::string& key)
{
    std::lock_guard lock(mutex_);
    failures_.erase(key);
}

} // namespace dict::auth
