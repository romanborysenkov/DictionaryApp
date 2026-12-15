#include "auth/Auth.h"
#include "http/Api.h"
#include "http/Routes.h"
#include "http/Store.h"

namespace dict::http {

namespace {

const std::string kTime = "'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'";

crow::json::wvalue okResult(const std::string& id)
{
    crow::json::wvalue r;
    r["id"] = id;
    r["ok"] = true;
    return r;
}

crow::json::wvalue failResult(const std::string& id, const std::string& code, const std::string& message)
{
    crow::json::wvalue r;
    r["id"] = id;
    r["ok"] = false;
    r["code"] = code;
    r["message"] = message;
    return r;
}

// One change from a device. Entries: the whole entry (created if unknown) or a delete; answers: as POST /reviews.
void applyOp(pqxx::work& tx, const std::string& userId, const crow::json::rvalue& op, const std::string& type)
{
    if (type == "entry_put") {
        if (!op.has("entry") || op["entry"].t() != crow::json::type::Object)
            throw HttpError(400, "invalid_field", "Поле «entry» має бути обʼєктом");
        auto in = parseEntry(op["entry"]);
        if (in.id.empty())
            throw HttpError(400, "invalid_field", "У записі немає id");
        const auto found = tx.exec("SELECT user_id, deleted_at IS NOT NULL FROM entries WHERE id = $1 FOR UPDATE", pqxx::params{in.id});
        if (found.empty())
            insertEntry(tx, userId, in);
        else if (found[0][0].as<std::string>() != userId)
            throw HttpError(409, "conflict", "Такий запис уже існує");
        else if (!found[0][1].as<bool>())
            updateEntry(tx, userId, in.id, in);
        // deleted elsewhere: the delete wins, the device learns it on the next pull
    } else if (type == "entry_delete") {
        const auto id = reqString(op, "entry_id", 36);
        if (!isUuid(id))
            throw HttpError(400, "invalid_field", "entry_id має бути UUID");
        tx.exec("UPDATE entries SET deleted_at = now(), updated_at = now() WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL",
                pqxx::params{id, userId});
    } else if (type == "review") {
        if (!op.has("review") || op["review"].t() != crow::json::type::Object)
            throw HttpError(400, "invalid_field", "Поле «review» має бути обʼєктом");
        applyReview(tx, userId, parseReview(op["review"]));
    } else
        throw HttpError(400, "invalid_field", "Невідомий тип зміни");
}

} // namespace

void registerSyncRoutes(crow::SimpleApp& app, Services& s)
{
    // Changes after `since` (0 = everything): entries (deleted ones as {id, deleted: true}), cards and answers, at most `limit`
    // (default 1000) changes; `more` says to ask again from `cursor`. `reset` means the device's cursor is unknown
    // here (the database was restored): start over from 0.
    CROW_ROUTE(app, "/api/v1/sync").methods(crow::HTTPMethod::GET)([&s](const crow::request& req) {
        return handle([&] {
            const auto p = auth::authenticate(req, s.config, s.pool);
            long long since = 0, limit = 1000;
            try {
                if (!queryParam(req, "since").empty())
                    since = std::max(0LL, std::stoll(queryParam(req, "since")));
                if (!queryParam(req, "limit").empty())
                    limit = std::clamp(std::stoll(queryParam(req, "limit")), 1LL, 5000LL);
            } catch (const std::exception&) {
                throw HttpError(400, "bad_request", "Некоректні since / limit");
            }
            auto conn = s.pool.acquire();
            pqxx::work tx(*conn);
            lockUserData(tx, p.userId, false);
            const auto last = tx.exec("SELECT last_value, is_called FROM sync_seq").one_row();
            const long long top = last[1].as<bool>() ? last[0].as<long long>() : 0;
            if (since > top) {
                tx.commit();
                return rawJson(200, R"({"reset": true, "entries": [], "cards": [], "reviews": [], "cursor": 0, "more": false})");
            }
            const auto window = tx.exec("SELECT max(n), count(*) FROM (SELECT n FROM ("
                                        "  SELECT sync_seq AS n FROM entries WHERE user_id = $1 AND sync_seq > $2 "
                                        "  UNION ALL SELECT sync_seq FROM cards WHERE user_id = $1 AND sync_seq > $2 "
                                        "  UNION ALL SELECT sync_seq FROM review_log WHERE user_id = $1 AND sync_seq > $2) x ORDER BY n LIMIT $3) y",
                                        pqxx::params{p.userId, since, limit})
                                    .one_row();
            const long long count = window[1].as<long long>();
            const long long upto = count ? window[0].as<long long>() : since;
            const auto row = tx.exec(
                                  "SELECT json_build_object("
                                  "'reset', false, 'cursor', $3::bigint, 'more', $4::boolean, "
                                  "'entries', COALESCE((SELECT json_agg(CASE WHEN e.deleted_at IS NULL THEN " + kEntryJson +
                                      " ELSE json_build_object('id', e.id, 'deleted', true) END ORDER BY e.sync_seq) "
                                  "  FROM entries e WHERE e.user_id = $1 AND e.sync_seq > $2 AND e.sync_seq <= $3), '[]'::json), "
                                  "'cards', COALESCE((SELECT json_agg(" + kCardJson + " ORDER BY c.sync_seq) "
                                  "  FROM cards c WHERE c.user_id = $1 AND c.sync_seq > $2 AND c.sync_seq <= $3), '[]'::json), "
                                  "'reviews', COALESCE((SELECT json_agg(json_build_object('id', r.id, 'entry_id', r.entry_id, "
                                  "  'direction', r.direction, 'rating', r.rating, 'mode', r.mode, 'duration_ms', r.duration_ms, "
                                  "  'reviewed_at', to_char(r.reviewed_at AT TIME ZONE 'UTC', " + kTime + ")) ORDER BY r.sync_seq) "
                                  "  FROM review_log r WHERE r.user_id = $1 AND r.sync_seq > $2 AND r.sync_seq <= $3), '[]'::json)"
                                  ")::text",
                                  pqxx::params{p.userId, since, upto, count == limit})
                                 .one_row();
            tx.commit();
            return rawJson(200, row[0].as<std::string>());
        });
    });

    // Changes made on a device (offline too), in order: {"ops": [{"id": "...", "type": "entry_put" | "entry_delete" |
    // "review", ...}]}, up to 1000. Each is applied on its own: one bad change does not stop the others; the answer
    // lists every change with ok, or the reason it was refused (for example, a duplicate English text).
    CROW_ROUTE(app, "/api/v1/sync/push").methods(crow::HTTPMethod::POST)([&s](const crow::request& req) {
        return handle([&] {
            requireCsrf(req);
            const auto p = auth::authenticate(req, s.config, s.pool);
            const auto b = body(req);
            if (!b.has("ops") || b["ops"].t() != crow::json::type::List)
                throw HttpError(400, "invalid_field", "Поле «ops» має бути списком");
            const auto& ops = b["ops"].lo();
            if (ops.empty() || ops.size() > 1000)
                throw HttpError(400, "out_of_range", "За раз можна надіслати від 1 до 1000 змін");

            auto conn = s.pool.acquire();
            pqxx::work tx(*conn);
            lockUserData(tx, p.userId, true);
            std::vector<crow::json::wvalue> results;
            for (std::size_t i = 0; i < ops.size(); ++i) {
                const auto& op = ops[i];
                std::string id = std::to_string(i);
                if (op.t() == crow::json::type::Object && op.has("id") && op["id"].t() == crow::json::type::String)
                    id = std::string(op["id"].s()).substr(0, 64);
                tx.exec("SAVEPOINT op");
                try {
                    if (op.t() != crow::json::type::Object)
                        throw HttpError(400, "invalid_field", "Очікується обʼєкт");
                    applyOp(tx, p.userId, op, reqString(op, "type", 20));
                    tx.exec("RELEASE SAVEPOINT op");
                    results.push_back(okResult(id));
                } catch (const HttpError& e) {
                    tx.exec("ROLLBACK TO SAVEPOINT op");
                    results.push_back(failResult(id, e.code, e.what()));
                } catch (const pqxx::data_exception& e) {
                    tx.exec("ROLLBACK TO SAVEPOINT op");
                    results.push_back(failResult(id, "invalid_data", "Некоректні дані"));
                }
            }
            tx.commit();
            crow::json::wvalue out;
            out["results"] = std::move(results);
            return json(200, out);
        });
    });
}

} // namespace dict::http
