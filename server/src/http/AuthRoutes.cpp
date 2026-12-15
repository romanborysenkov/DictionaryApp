#include "auth/Auth.h"
#include "core/Crypto.h"
#include "core/HttpClient.h"
#include "core/Log.h"
#include "http/Api.h"
#include "http/Routes.h"

namespace dict::http {

namespace {

constexpr std::size_t kMinPassword = 8;

struct GoogleProfile {
    std::string sub, email, name;
};

// Checks a Google ID token with Google (signature and expiry) and that it was issued for our client to a verified email.
GoogleProfile verifyGoogleToken(const std::string& idToken, const std::string& clientId)
{
    const auto r = http_client::get("https://oauth2.googleapis.com/tokeninfo?id_token=" + http_client::urlEncode(idToken));
    if (r.status == 0)
        throw HttpError(502, "google_unreachable", "Не вдалося звʼязатися з Google. Спробуйте ще раз.");
    const auto j = crow::json::load(r.body);
    if (r.status != 200 || !j || j.t() != crow::json::type::Object)
        throw HttpError(401, "google_invalid", "Google не підтвердив вхід. Спробуйте ще раз.");
    const auto str = [&](const char* k) { return j.has(k) && j[k].t() == crow::json::type::String ? std::string(j[k].s()) : std::string(); };
    if (str("aud") != clientId)
        throw HttpError(401, "google_invalid", "Цей вхід через Google призначений для іншого застосунку");
    if (str("iss") != "accounts.google.com" && str("iss") != "https://accounts.google.com")
        throw HttpError(401, "google_invalid", "Google не підтвердив вхід. Спробуйте ще раз.");
    if (str("email_verified") != "true" || str("email").empty())
        throw HttpError(403, "google_email_unverified", "Пошта цього Google-акаунта не підтверджена");
    GoogleProfile g{str("sub"), normalizeEmail(str("email")), str("name")};
    if (g.sub.empty())
        throw HttpError(401, "google_invalid", "Google не підтвердив вхід. Спробуйте ще раз.");
    if (g.name.empty())
        g.name = g.email.substr(0, g.email.find('@'));
    return g;
}

// Sign-up is open while there are no users (the first one is the owner) or when DICT_ALLOW_SIGNUP is set.
bool signupOpen(pqxx::transaction_base& tx, const Config& config)
{
    return config.allowSignup || tx.exec("SELECT 1 FROM users LIMIT 1").empty();
}

void requirePasswordShape(const std::string& password)
{
    if (password.size() < kMinPassword)
        throw HttpError(422, "weak_password", "Пароль має бути щонайменше з 8 символів");
    if (password.size() > 200)
        throw HttpError(422, "too_long", "Пароль задовгий");
}

crow::json::wvalue meJson(pqxx::transaction_base& tx, const std::string& userId)
{
    const auto u = tx.exec(
                         "SELECT u.id, u.email, u.display_name, u.password_hash IS NOT NULL, "
                         "to_char(u.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"'), "
                         "(SELECT email FROM user_identities i WHERE i.user_id = u.id AND i.provider = 'google' LIMIT 1) "
                         "FROM users u WHERE u.id = $1",
                         pqxx::params{userId})
                       .one_row();
    crow::json::wvalue me;
    me["id"] = u[0].as<std::string>();
    me["email"] = u[1].as<std::string>();
    me["display_name"] = u[2].as<std::string>();
    me["has_password"] = u[3].as<bool>();
    me["created_at"] = u[4].as<std::string>();
    me["google"]["linked"] = !u[5].is_null();
    if (u[5].is_null())
        me["google"]["email"] = nullptr;
    else
        me["google"]["email"] = u[5].as<std::string>();
    return me;
}

crow::response signedIn(pqxx::work& tx, const std::string& userId, const crow::request& req, Services& s, int status = 200)
{
    const auto session = auth::createSession(tx, userId, s.config, req.get_header_value("User-Agent"), clientIp(req));
    auto body = meJson(tx, userId);
    tx.commit();
    auto res = json(status, body);
    auth::attachSessionCookies(res, session, s.config);
    return res;
}

} // namespace

void registerAuthRoutes(crow::SimpleApp& app, Services& s)
{
    static auth::LoginLimiter limiter;

    // What the login page needs to know before anyone signs in.
    CROW_ROUTE(app, "/api/v1/auth/config").methods(crow::HTTPMethod::GET)([&s] {
        return handle([&] {
            auto conn = s.pool.acquire();
            pqxx::read_transaction tx(*conn);
            crow::json::wvalue out;
            out["signup_open"] = signupOpen(tx, s.config);
            if (s.config.googleClientId.empty())
                out["google_client_id"] = nullptr;
            else
                out["google_client_id"] = s.config.googleClientId;
            return json(200, out);
        });
    });

    CROW_ROUTE(app, "/api/v1/auth/register").methods(crow::HTTPMethod::POST)([&s](const crow::request& req) {
        return handle([&] {
            requireCsrf(req);
            const auto b = body(req);
            const auto email = normalizeEmail(reqString(b, "email", 254));
            const auto password = b.has("password") && b["password"].t() == crow::json::type::String ? std::string(b["password"].s()) : std::string();
            requirePasswordShape(password);
            auto name = optString(b, "display_name", 80).value_or("");
            if (name.empty())
                name = email.substr(0, email.find('@'));

            auto conn = s.pool.acquire();
            pqxx::work tx(*conn);
            tx.exec("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE"); // two "first users" at once must not both pass the check
            if (!signupOpen(tx, s.config))
                throw HttpError(403, "signup_closed", "Реєстрацію закрито");
            if (!tx.exec("SELECT 1 FROM users WHERE email = $1", pqxx::params{email}).empty())
                throw HttpError(409, "email_taken", "Ця пошта вже зареєстрована — увійдіть");
            const auto id = tx.exec("INSERT INTO users (email, password_hash, display_name, password_changed_at) VALUES ($1, $2, $3, now()) RETURNING id",
                                    pqxx::params{email, crypto::hashPassword(password), name})
                                .one_row()[0].as<std::string>();
            tx.exec("INSERT INTO user_settings (user_id) VALUES ($1)", pqxx::params{id});
            log::info("auth", "registered " + email);
            return signedIn(tx, id, req, s, 201);
        });
    });

    CROW_ROUTE(app, "/api/v1/auth/login").methods(crow::HTTPMethod::POST)([&s](const crow::request& req) {
        return handle([&] {
            requireCsrf(req);
            const auto b = body(req);
            const auto email = normalizeEmail(reqString(b, "email", 254));
            const auto password = b.has("password") && b["password"].t() == crow::json::type::String ? std::string(b["password"].s()) : std::string();
            const auto key = clientIp(req) + "|" + email;
            if (!limiter.allowed(key))
                throw HttpError(429, "too_many_attempts", "Забагато спроб. Спробуйте за 15 хвилин.");

            auto conn = s.pool.acquire();
            pqxx::work tx(*conn);
            const auto rows = tx.exec("SELECT id, password_hash, status FROM users WHERE email = $1", pqxx::params{email});
            if (rows.empty() || rows[0][1].is_null() || !crypto::verifyPassword(rows[0][1].as<std::string>(), password)) {
                limiter.failed(key);
                if (!rows.empty() && rows[0][1].is_null())
                    throw HttpError(401, "use_google", "Для цього акаунта вхід через Google");
                throw HttpError(401, "invalid_credentials", "Неправильна пошта або пароль");
            }
            if (rows[0][2].as<std::string>() != "active")
                throw HttpError(403, "account_blocked", "Обліковий запис заблоковано");
            limiter.succeeded(key);
            return signedIn(tx, rows[0][0].as<std::string>(), req, s);
        });
    });

    // Sign in with Google: the client sends the ID token ("credential") from Google Identity Services.
    // A known Google account signs in; an account with the same verified email gets Google linked; otherwise a new
    // user is created if sign-up is open.
    CROW_ROUTE(app, "/api/v1/auth/google").methods(crow::HTTPMethod::POST)([&s](const crow::request& req) {
        return handle([&] {
            requireCsrf(req);
            if (s.config.googleClientId.empty())
                throw HttpError(404, "google_off", "Вхід через Google не налаштовано");
            const auto b = body(req);
            const auto g = verifyGoogleToken(reqString(b, "credential", 4096), s.config.googleClientId);

            auto conn = s.pool.acquire();
            pqxx::work tx(*conn);
            tx.exec("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE");
            std::string userId;
            const auto known = tx.exec("SELECT user_id FROM user_identities WHERE provider = 'google' AND subject = $1", pqxx::params{g.sub});
            if (!known.empty()) {
                userId = known[0][0].as<std::string>();
            } else {
                const auto byEmail = tx.exec("SELECT id FROM users WHERE email = $1", pqxx::params{g.email});
                if (!byEmail.empty()) {
                    userId = byEmail[0][0].as<std::string>();
                } else {
                    if (!signupOpen(tx, s.config))
                        throw HttpError(403, "signup_closed", "Реєстрацію закрито");
                    userId = tx.exec("INSERT INTO users (email, display_name) VALUES ($1, $2) RETURNING id", pqxx::params{g.email, g.name.substr(0, 80)})
                                 .one_row()[0].as<std::string>();
                    tx.exec("INSERT INTO user_settings (user_id) VALUES ($1)", pqxx::params{userId});
                    log::info("auth", "registered with Google " + g.email);
                }
                tx.exec("INSERT INTO user_identities (user_id, provider, subject, email) VALUES ($1, 'google', $2, $3)",
                        pqxx::params{userId, g.sub, g.email});
            }
            if (tx.exec("SELECT status FROM users WHERE id = $1", pqxx::params{userId}).one_row()[0].as<std::string>() != "active")
                throw HttpError(403, "account_blocked", "Обліковий запис заблоковано");
            return signedIn(tx, userId, req, s);
        });
    });

    CROW_ROUTE(app, "/api/v1/auth/refresh").methods(crow::HTTPMethod::POST)([&s](const crow::request& req) {
        return handle([&] {
            requireCsrf(req);
            const auto token = cookie(req, auth::kRefreshCookie);
            auto conn = s.pool.acquire();
            pqxx::work tx(*conn);
            const auto rows = token.empty() ? pqxx::result{} : tx.exec(
                "SELECT s.id, s.user_id, u.status FROM sessions s JOIN users u ON u.id = s.user_id "
                "WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now() FOR UPDATE OF s", pqxx::params{crypto::sha256Hex(token)});
            if (rows.empty() || rows[0][2].as<std::string>() != "active") {
                auto res = error(401, "unauthenticated", "Сесія завершилась — увійдіть знову");
                auth::clearSessionCookies(res, s.config);
                return res;
            }
            // Rotate: the old refresh token stops working immediately.
            auth::IssuedSession next;
            next.sessionId = rows[0][0].as<std::string>();
            next.refreshToken = crypto::randomToken(32);
            tx.exec("UPDATE sessions SET token_hash = $2, last_used_at = now(), expires_at = now() + make_interval(secs => $3) WHERE id = $1",
                    pqxx::params{next.sessionId, crypto::sha256Hex(next.refreshToken), static_cast<double>(auth::kRefreshTtlSec)});
            next.accessToken = auth::issueAccessToken(rows[0][1].as<std::string>(), next.sessionId, s.config);
            tx.commit();
            crow::json::wvalue ok;
            ok["status"] = "ok";
            auto res = json(200, ok);
            auth::attachSessionCookies(res, next, s.config);
            return res;
        });
    });

    CROW_ROUTE(app, "/api/v1/auth/logout").methods(crow::HTTPMethod::POST)([&s](const crow::request& req) {
        return handle([&] {
            requireCsrf(req);
            const auto token = cookie(req, auth::kRefreshCookie);
            if (!token.empty()) {
                auto conn = s.pool.acquire();
                pqxx::work tx(*conn);
                tx.exec("UPDATE sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL", pqxx::params{crypto::sha256Hex(token)});
                tx.commit();
            }
            auto res = noContent();
            auth::clearSessionCookies(res, s.config);
            return res;
        });
    });

    CROW_ROUTE(app, "/api/v1/me").methods(crow::HTTPMethod::GET, crow::HTTPMethod::PATCH)([&s](const crow::request& req) {
        return handle([&] {
            const auto p = auth::authenticate(req, s.config, s.pool);
            auto conn = s.pool.acquire();
            pqxx::work tx(*conn);
            if (req.method == crow::HTTPMethod::PATCH) {
                requireCsrf(req);
                const auto b = body(req);
                if (const auto name = optString(b, "display_name", 80)) {
                    if (name->empty())
                        throw HttpError(422, "missing_field", "Імʼя не може бути порожнім");
                    tx.exec("UPDATE users SET display_name = $2 WHERE id = $1", pqxx::params{p.userId, *name});
                }
            }
            auto out = meJson(tx, p.userId);
            tx.commit();
            return json(200, out);
        });
    });

    // Set or change the password. Changing needs the current one; a Google-only account sets its first password without it.
    // Other sessions are signed out.
    CROW_ROUTE(app, "/api/v1/me/password").methods(crow::HTTPMethod::POST)([&s](const crow::request& req) {
        return handle([&] {
            requireCsrf(req);
            const auto p = auth::authenticate(req, s.config, s.pool);
            const auto b = body(req);
            const auto next = b.has("new_password") && b["new_password"].t() == crow::json::type::String ? std::string(b["new_password"].s()) : std::string();
            requirePasswordShape(next);
            auto conn = s.pool.acquire();
            pqxx::work tx(*conn);
            const auto row = tx.exec("SELECT password_hash FROM users WHERE id = $1", pqxx::params{p.userId}).one_row();
            if (!row[0].is_null()) {
                const auto current = b.has("current_password") && b["current_password"].t() == crow::json::type::String ? std::string(b["current_password"].s()) : std::string();
                if (!crypto::verifyPassword(row[0].as<std::string>(), current))
                    throw HttpError(401, "invalid_credentials", "Поточний пароль неправильний");
            }
            tx.exec("UPDATE users SET password_hash = $2, password_changed_at = now() WHERE id = $1", pqxx::params{p.userId, crypto::hashPassword(next)});
            tx.exec("UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL", pqxx::params{p.userId, p.sessionId});
            tx.commit();
            return noContent();
        });
    });
}

} // namespace dict::http
