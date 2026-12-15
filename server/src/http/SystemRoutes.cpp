#include "core/Log.h"
#include "http/Api.h"
#include "http/Routes.h"

#include <chrono>

namespace dict::http {

void registerSystemRoutes(crow::SimpleApp& app, Services& s)
{
    // Liveness plus a database round-trip; 503 when the database does not answer.
    CROW_ROUTE(app, "/api/v1/health").methods(crow::HTTPMethod::GET, crow::HTTPMethod::HEAD)([&s] {
        crow::json::wvalue out;
        out["version"] = DICT_VERSION;
        const auto started = std::chrono::steady_clock::now();
        try {
            auto conn = s.pool.acquire(std::chrono::seconds(2));
            pqxx::nontransaction(*conn).exec("SELECT 1");
            out["status"] = "ok";
            out["db"]["status"] = "ok";
        } catch (const std::exception& e) {
            log::warn("health", e.what());
            out["status"] = "degraded";
            out["db"]["status"] = "error";
        }
        out["db"]["latency_ms"] = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - started).count();
        return json(out["status"].dump() == "\"ok\"" ? 200 : 503, out);
    });

    CROW_ROUTE(app, "/api/v1/meta").methods(crow::HTTPMethod::GET)([&s] {
        return handle([&] {
            crow::json::wvalue out;
            out["name"] = "Dictionary";
            out["version"] = DICT_VERSION;
            out["env"] = s.config.env;
            std::vector<crow::json::wvalue> list;
            for (const auto& m : s.migrator.applied()) {
                crow::json::wvalue item;
                item["version"] = m.version;
                item["applied_at"] = m.appliedAt;
                list.push_back(std::move(item));
            }
            out["migrations"] = std::move(list);
            return json(200, out);
        });
    });

    CROW_CATCHALL_ROUTE(app)([](const crow::request&, crow::response& res) {
        res = error(404, "not_found", "Не знайдено");
        res.end();
    });
}

} // namespace dict::http
