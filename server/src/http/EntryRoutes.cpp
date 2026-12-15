#include "auth/Auth.h"
#include "http/Api.h"
#include "http/Routes.h"
#include "http/Store.h"

#include <algorithm>
#include <set>

namespace dict::http {


void registerEntryRoutes(crow::SimpleApp& app, Services& s)
{
    // List with search and filters. counts are over the whole dictionary (for the filter chips).
    //   ?q=   matches English text and translations   ?kind=word|phrase|phrasal_verb|idiom   ?tag=name
    //   ?status=new|learning|learned   ?limit=1..5000 (default 500)  ?offset=
    CROW_ROUTE(app, "/api/v1/entries").methods(crow::HTTPMethod::GET)([&s](const crow::request& req) {
        return handle([&] {
            const auto p = auth::authenticate(req, s.config, s.pool);
            const auto q = queryParam(req, "q");
            const auto kind = queryParam(req, "kind");
            const auto tag = queryParam(req, "tag");
            const auto status = queryParam(req, "status");
            if (!status.empty() && status != "new" && status != "learning" && status != "learned")
                throw HttpError(400, "bad_request", "Невідомий статус");
            if (!kind.empty() && !kKinds.count(kind))
                throw HttpError(400, "bad_request", "Невідомий тип запису");
            long long limit = 500, offset = 0;
            try {
                if (!queryParam(req, "limit").empty())
                    limit = std::clamp(std::stoll(queryParam(req, "limit")), 1LL, 5000LL);
                if (!queryParam(req, "offset").empty())
                    offset = std::max(0LL, std::stoll(queryParam(req, "offset")));
            } catch (const std::exception&) {
                throw HttpError(400, "bad_request", "Некоректні limit / offset");
            }

            auto conn = s.pool.acquire();
            pqxx::work tx(*conn);
            const std::string where =
                "e.user_id = $1 AND e.deleted_at IS NULL "
                "AND ($2 = '' OR e.text_en ILIKE $3 OR array_to_string(e.translations, ' ') ILIKE $3) "
                "AND ($4 = '' OR e.kind = $4) "
                "AND ($5 = '' OR EXISTS (SELECT 1 FROM entry_tags et JOIN tags t ON t.id = et.tag_id WHERE et.entry_id = e.id AND t.name = $5)) "
                "AND ($8 = '' OR entry_status(e.id) = $8)";
            const auto row = tx.exec(
                                  "SELECT json_build_object("
                                  "'items', COALESCE((SELECT json_agg(x.j) FROM (SELECT " + kEntryJson + " AS j FROM entries e WHERE " + where +
                                      " ORDER BY e.created_at DESC, e.id LIMIT $6 OFFSET $7) x), '[]'::json), "
                                  "'total', (SELECT count(*) FROM entries e WHERE " + where + "), "
                                  "'counts', (SELECT json_build_object("
                                  "  'all', count(*), 'word', count(*) FILTER (WHERE kind = 'word'), 'phrase', count(*) FILTER (WHERE kind = 'phrase'), "
                                  "  'phrasal_verb', count(*) FILTER (WHERE kind = 'phrasal_verb'), 'idiom', count(*) FILTER (WHERE kind = 'idiom')) "
                                  "  FROM entries WHERE user_id = $1 AND deleted_at IS NULL), "
                                  "'statuses', (SELECT json_build_object('new', count(*) FILTER (WHERE st = 'new'), "
                                  "  'learning', count(*) FILTER (WHERE st = 'learning'), 'learned', count(*) FILTER (WHERE st = 'learned')) "
                                  "  FROM (SELECT entry_status(id) AS st FROM entries WHERE user_id = $1 AND deleted_at IS NULL) x), "
                                  "'tags', COALESCE((SELECT json_agg(t.name ORDER BY t.name) FROM tags t WHERE t.user_id = $1 "
                                  "  AND EXISTS (SELECT 1 FROM entry_tags et JOIN entries x ON x.id = et.entry_id WHERE et.tag_id = t.id AND x.deleted_at IS NULL)), '[]'::json)"
                                  ")::text",
                                  pqxx::params{p.userId, q, likePattern(q), kind, tag, limit, offset, status})
                                 .one_row();
            tx.commit();
            return rawJson(200, row[0].as<std::string>());
        });
    });

    CROW_ROUTE(app, "/api/v1/entries").methods(crow::HTTPMethod::POST)([&s](const crow::request& req) {
        return handle([&] {
            requireCsrf(req);
            const auto p = auth::authenticate(req, s.config, s.pool);
            const auto in = parseEntry(body(req));
            auto conn = s.pool.acquire();
            pqxx::work tx(*conn);
            lockUserData(tx, p.userId, true);
            const auto id = insertEntry(tx, p.userId, in);
            auto out = entryJson(tx, p.userId, id);
            tx.commit();
            return rawJson(201, out);
        });
    });

    // Many entries at once (quick add, CSV import). Duplicates of existing entries, or within the batch, are skipped.
    CROW_ROUTE(app, "/api/v1/entries/bulk").methods(crow::HTTPMethod::POST)([&s](const crow::request& req) {
        return handle([&] {
            requireCsrf(req);
            const auto p = auth::authenticate(req, s.config, s.pool);
            const auto b = body(req);
            if (!b.has("items") || b["items"].t() != crow::json::type::List)
                throw HttpError(422, "invalid_field", "Поле «items» має бути списком");
            const auto& items = b["items"].lo();
            if (items.empty() || items.size() > 2000)
                throw HttpError(422, "out_of_range", "За раз можна додати від 1 до 2000 записів");

            std::vector<EntryInput> inputs;
            for (std::size_t i = 0; i < items.size(); ++i) {
                if (items[i].t() != crow::json::type::Object)
                    throw HttpError(422, "invalid_field", "Рядок " + std::to_string(i + 1) + ": очікується обʼєкт");
                try {
                    inputs.push_back(parseEntry(items[i]));
                } catch (const HttpError& e) {
                    throw HttpError(e.status, e.code, "Рядок " + std::to_string(i + 1) + ": " + e.what());
                }
            }

            auto conn = s.pool.acquire();
            pqxx::work tx(*conn);
            lockUserData(tx, p.userId, true);
            std::vector<std::string> skipped;
            int created = 0;
            for (const auto& in : inputs) {
                tx.exec("SAVEPOINT item");
                try {
                    insertEntry(tx, p.userId, in);
                    tx.exec("RELEASE SAVEPOINT item");
                    ++created;
                } catch (const HttpError& e) {
                    tx.exec("ROLLBACK TO SAVEPOINT item");
                    if (e.code != "duplicate")
                        throw;
                    skipped.push_back(in.textEn);
                }
            }
            tx.commit();
            crow::json::wvalue out;
            out["created"] = created;
            out["skipped"] = skipped;
            return json(200, out);
        });
    });

    CROW_ROUTE(app, "/api/v1/entries/<string>").methods(crow::HTTPMethod::GET, crow::HTTPMethod::PUT, crow::HTTPMethod::DELETE)(
        [&s](const crow::request& req, const std::string& rawId) {
            return handle([&] {
                const auto id = requireEntryId(rawId);
                const auto p = auth::authenticate(req, s.config, s.pool);
                auto conn = s.pool.acquire();
                pqxx::work tx(*conn);
                if (req.method == crow::HTTPMethod::GET) {
                    auto out = entryJson(tx, p.userId, id);
                    tx.commit();
                    return rawJson(200, out);
                }
                requireCsrf(req);
                lockUserData(tx, p.userId, true);
                const auto found = tx.exec("SELECT user_id, deleted_at IS NOT NULL FROM entries WHERE id = $1 FOR UPDATE", pqxx::params{id});
                const bool live = !found.empty() && found[0][0].as<std::string>() == p.userId && !found[0][1].as<bool>();
                if (req.method == crow::HTTPMethod::DELETE) {
                    if (!live)
                        throw HttpError(404, "not_found", "Запис не знайдено");
                    tx.exec("UPDATE entries SET deleted_at = now(), updated_at = now() WHERE id = $1", pqxx::params{id});
                    tx.commit();
                    return noContent();
                }
                // PUT replaces the whole entry, or creates it under this id (an entry made offline).
                auto in = parseEntry(body(req));
                if (live)
                    updateEntry(tx, p.userId, id, in);
                else if (found.empty()) {
                    in.id = id;
                    insertEntry(tx, p.userId, in);
                } else
                    throw HttpError(404, "not_found", "Запис не знайдено");
                auto out = entryJson(tx, p.userId, id);
                tx.commit();
                return rawJson(200, out);
            });
        });
}

} // namespace dict::http
