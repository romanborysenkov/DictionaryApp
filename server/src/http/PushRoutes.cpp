#include "auth/Auth.h"
#include "core/Crypto.h"
#include "http/Api.h"
#include "http/Reminders.h"
#include "http/Routes.h"

namespace dict::http {

// Push reminders: the server's public key, the user's subscribed browsers, and a test message. When reminders go out
// is in the user's settings (settings.reminders); ReminderJob sends them.
void registerPushRoutes(crow::SimpleApp& app, Services& s)
{
    CROW_ROUTE(app, "/api/v1/push").methods(crow::HTTPMethod::GET)([&s](const crow::request& req) {
        return handle([&] {
            const auto p = auth::authenticate(req, s.config, s.pool);
            auto conn = s.pool.acquire();
            pqxx::work tx(*conn);
            const auto row = tx.exec(
                "SELECT json_build_object('public_key', $2::text, 'subscriptions', COALESCE(json_agg(json_build_object("
                "  'endpoint', endpoint, 'user_agent', user_agent, "
                "  'created_at', to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')) ORDER BY created_at), '[]'::json))::text "
                "FROM push_subscriptions WHERE user_id = $1",
                pqxx::params{p.userId, crypto::base64UrlEncode(s.vapid.publicKey)}).one_row();
            tx.commit();
            return rawJson(200, row[0].as<std::string>());
        });
    });

    // {endpoint, keys: {p256dh, auth}, user_agent?}: PushSubscription.toJSON() from the browser. The same browser
    // subscribing again (or for another user after a sign-in) replaces its row.
    CROW_ROUTE(app, "/api/v1/push/subscriptions").methods(crow::HTTPMethod::POST)([&s](const crow::request& req) {
        return handle([&] {
            requireCsrf(req);
            const auto p = auth::authenticate(req, s.config, s.pool);
            const auto b = body(req);
            const auto endpoint = reqString(b, "endpoint", 2000);
            const bool localTest = s.config.env == "dev"
                && (endpoint.rfind("http://localhost:", 0) == 0 || endpoint.rfind("http://127.0.0.1:", 0) == 0);
            if (endpoint.rfind("https://", 0) != 0 && !localTest)
                throw HttpError(400, "invalid_field", "endpoint має бути https-адресою");
            if (!b.has("keys") || b["keys"].t() != crow::json::type::Object)
                throw HttpError(400, "invalid_field", "Поле «keys» має бути обʼєктом");
            const auto p256dh = reqString(b["keys"], "p256dh", 200), authKey = reqString(b["keys"], "auth", 100);
            std::string rawKey, rawAuth;
            if (!crypto::base64UrlDecode(p256dh, rawKey) || rawKey.size() != 65 || rawKey[0] != '\x04'
                || !crypto::base64UrlDecode(authKey, rawAuth) || rawAuth.size() != 16)
                throw HttpError(400, "invalid_field", "Некоректні ключі підписки");
            const auto ua = optString(b, "user_agent", 300).value_or("");
            auto conn = s.pool.acquire();
            pqxx::work tx(*conn);
            tx.exec("INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent) VALUES ($1, $2, $3, $4, $5) "
                    "ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, "
                    "user_agent = EXCLUDED.user_agent, failures = 0",
                    pqxx::params{p.userId, endpoint, p256dh, authKey, ua});
            tx.commit();
            return noContent();
        });
    });

    CROW_ROUTE(app, "/api/v1/push/subscriptions/delete").methods(crow::HTTPMethod::POST)([&s](const crow::request& req) {
        return handle([&] {
            requireCsrf(req);
            const auto p = auth::authenticate(req, s.config, s.pool);
            const auto endpoint = reqString(body(req), "endpoint", 2000);
            auto conn = s.pool.acquire();
            pqxx::work tx(*conn);
            tx.exec("DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2", pqxx::params{p.userId, endpoint});
            tx.commit();
            return noContent();
        });
    });

    // Sends the reminder as it would look now to every browser of the user.
    CROW_ROUTE(app, "/api/v1/push/test").methods(crow::HTTPMethod::POST)([&s](const crow::request& req) {
        return handle([&] {
            requireCsrf(req);
            const auto p = auth::authenticate(req, s.config, s.pool);
            Message m;
            {
                auto conn = s.pool.acquire();
                pqxx::work tx(*conn);
                m = reminderMessage(tx, p.userId);
                tx.commit();
            }
            const auto st = sendToUser(s, p.userId, reminderPayload(m));
            crow::json::wvalue out;
            out["sent"] = st.sent;
            out["failed"] = st.failed;
            out["removed"] = st.removed;
            out["title"] = m.title;
            out["body"] = m.body;
            return json(200, out);
        });
    });
}

} // namespace dict::http
