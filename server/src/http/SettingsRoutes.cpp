#include "auth/Auth.h"
#include "http/Api.h"
#include "http/Routes.h"

namespace dict::http {

// User settings are one JSON object. The client owns its shape and fills in defaults, so a new setting needs no migration;
// the server only checks that it is an object of reasonable size.
void registerSettingsRoutes(crow::SimpleApp& app, Services& s)
{
    CROW_ROUTE(app, "/api/v1/settings").methods(crow::HTTPMethod::GET, crow::HTTPMethod::PUT)([&s](const crow::request& req) {
        return handle([&] {
            const auto p = auth::authenticate(req, s.config, s.pool);
            auto conn = s.pool.acquire();
            pqxx::work tx(*conn);
            if (req.method == crow::HTTPMethod::PUT) {
                requireCsrf(req);
                if (req.body.size() > 32 * 1024)
                    throw HttpError(413, "too_large", "Налаштування завеликі");
                const auto b = body(req);
                if (!b.has("settings") || b["settings"].t() != crow::json::type::Object)
                    throw HttpError(422, "invalid_field", "Поле «settings» має бути обʼєктом");
                crow::json::wvalue settings(b["settings"]);
                tx.exec("INSERT INTO user_settings (user_id, settings, updated_at) VALUES ($1, $2::jsonb, now()) "
                        "ON CONFLICT (user_id) DO UPDATE SET settings = EXCLUDED.settings, updated_at = now()",
                        pqxx::params{p.userId, settings.dump()});
            }
            const auto rows = tx.exec(
                "SELECT json_build_object('settings', settings, "
                "'updated_at', to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'))::text "
                "FROM user_settings WHERE user_id = $1",
                pqxx::params{p.userId});
            tx.commit();
            return rawJson(200, rows.empty() ? std::string(R"({"settings":{},"updated_at":null})") : rows[0][0].as<std::string>());
        });
    });
}

} // namespace dict::http
