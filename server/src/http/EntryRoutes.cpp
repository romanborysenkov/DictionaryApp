#include "auth/Auth.h"
#include "http/Api.h"
#include "http/Routes.h"

#include <algorithm>
#include <set>

namespace dict::http {

namespace {

// One entry as JSON, built in SQL. Expects the entry as `e`.
const std::string kEntryJson =
    "json_build_object("
    "'id', e.id, 'kind', e.kind, 'text_en', e.text_en, 'translations', e.translations, "
    "'transcription', e.transcription, 'part_of_speech', e.part_of_speech, 'examples', e.examples, "
    "'notes', e.notes, 'level', e.level, 'image_id', e.image_id, "
    "'status', entry_status(e.id), "
    "'progress', COALESCE((SELECT json_agg(json_build_object('direction', c.direction, 'state', c.state, 'stability', c.stability, "
    "  'reps', c.reps, 'lapses', c.lapses, 'due', to_char(c.due AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')) ORDER BY c.direction) "
    "  FROM cards c WHERE c.entry_id = e.id), '[]'::json), "
    "'tags', COALESCE((SELECT json_agg(t.name ORDER BY t.name) FROM entry_tags et JOIN tags t ON t.id = et.tag_id WHERE et.entry_id = e.id), '[]'::json), "
    "'created_at', to_char(e.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'), "
    "'updated_at', to_char(e.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'))";

const std::set<std::string> kKinds = {"word", "phrase", "phrasal_verb", "idiom"};
const std::set<std::string> kLevels = {"A1", "A2", "B1", "B2", "C1", "C2"};

struct EntryInput {
    std::string id; // empty: the server makes one
    std::string kind = "word";
    std::string textEn;
    std::vector<std::string> translations;
    std::string transcription, partOfSpeech, notes;
    std::string examplesJson = "[]";
    std::optional<std::string> level, imageId;
    std::vector<std::string> tags;
};

std::string trimmed(std::string v)
{
    const auto first = v.find_first_not_of(" \t\r\n");
    const auto last = v.find_last_not_of(" \t\r\n");
    return first == std::string::npos ? std::string() : v.substr(first, last - first + 1);
}

// Trimmed, non-empty, unique (case-sensitive) strings, each at most maxLen, at most maxCount of them.
std::vector<std::string> cleanList(const crow::json::rvalue& b, const char* key, std::size_t maxLen, std::size_t maxCount, const char* what)
{
    std::vector<std::string> out;
    for (auto& raw : stringList(b, key)) {
        auto v = trimmed(raw);
        if (v.empty() || std::find(out.begin(), out.end(), v) != out.end())
            continue;
        if (v.size() > maxLen)
            throw HttpError(422, "too_long", std::string(what) + " задовгий: «" + v.substr(0, 40) + "…»");
        out.push_back(v);
    }
    if (out.size() > maxCount)
        throw HttpError(422, "too_many", std::string("Забагато: ") + what);
    return out;
}

EntryInput parseEntry(const crow::json::rvalue& b)
{
    EntryInput in;
    if (auto id = optString(b, "id", 36); id && !id->empty()) {
        if (!isUuid(*id))
            throw HttpError(422, "invalid_field", "Поле «id» має бути UUID");
        in.id = *id;
    }
    in.kind = optString(b, "kind", 20).value_or("word");
    if (!kKinds.count(in.kind))
        throw HttpError(422, "invalid_field", "Невідомий тип запису");
    in.textEn = reqString(b, "text_en", 200);
    in.translations = cleanList(b, "translations", 200, 12, "переклад");
    if (in.translations.empty())
        throw HttpError(422, "missing_field", "Додайте хоча б один переклад");
    in.transcription = optString(b, "transcription", 100).value_or("");
    in.partOfSpeech = optString(b, "part_of_speech", 40).value_or("");
    in.notes = optString(b, "notes", 2000).value_or("");
    if (auto level = optString(b, "level", 2); level && !level->empty()) {
        if (!kLevels.count(*level))
            throw HttpError(422, "invalid_field", "Рівень має бути A1–C2");
        in.level = *level;
    }
    if (auto image = optString(b, "image_id", 36); image && !image->empty()) {
        if (!isUuid(*image))
            throw HttpError(422, "invalid_field", "Поле «image_id» має бути UUID");
        in.imageId = *image;
    }
    in.tags = cleanList(b, "tags", 40, 20, "тег");

    crow::json::wvalue::list examples;
    if (b.has("examples") && b["examples"].t() != crow::json::type::Null) {
        if (b["examples"].t() != crow::json::type::List)
            throw HttpError(422, "invalid_field", "Поле «examples» має бути списком");
        for (const auto& ex : b["examples"].lo()) {
            if (ex.t() != crow::json::type::Object)
                throw HttpError(422, "invalid_field", "Приклад має бути обʼєктом {en, uk}");
            const auto en = optString(ex, "en", 500).value_or("");
            const auto uk = optString(ex, "uk", 500).value_or("");
            if (en.empty())
                continue;
            crow::json::wvalue item;
            item["en"] = en;
            item["uk"] = uk;
            examples.push_back(std::move(item));
        }
    }
    if (examples.size() > 10)
        throw HttpError(422, "too_many", "Забагато прикладів");
    in.examplesJson = crow::json::wvalue(examples).dump();
    return in;
}

void requireOwnImage(pqxx::work& tx, const std::string& userId, const std::optional<std::string>& imageId)
{
    if (imageId && tx.exec("SELECT 1 FROM files WHERE id = $1 AND user_id = $2", pqxx::params{*imageId, userId}).empty())
        throw HttpError(422, "invalid_reference", "Картинку не знайдено");
}

void setTags(pqxx::work& tx, const std::string& userId, const std::string& entryId, const std::vector<std::string>& tags)
{
    tx.exec("DELETE FROM entry_tags WHERE entry_id = $1", pqxx::params{entryId});
    if (tags.empty())
        return;
    const auto arr = pgArray(tags);
    tx.exec("INSERT INTO tags (user_id, name) SELECT $1, unnest($2::text[]) ON CONFLICT (user_id, name) DO NOTHING", pqxx::params{userId, arr});
    tx.exec("INSERT INTO entry_tags (entry_id, tag_id) SELECT $1, id FROM tags WHERE user_id = $2 AND name = ANY($3::text[])",
            pqxx::params{entryId, userId, arr});
}

void requireUniqueText(pqxx::work& tx, const std::string& userId, const std::string& textEn, const std::string& exceptId)
{
    if (!tx.exec("SELECT 1 FROM entries WHERE user_id = $1 AND lower(text_en) = lower($2) AND deleted_at IS NULL AND id::text <> $3",
                 pqxx::params{userId, textEn, exceptId}).empty())
        throw HttpError(409, "duplicate", "«" + textEn + "» вже є у словнику");
}

// Inserts a new entry; returns its id. With a client id that already exists for this user, returns it unchanged
// (a retried create is harmless).
std::string insertEntry(pqxx::work& tx, const std::string& userId, const EntryInput& in)
{
    if (!in.id.empty()) {
        const auto existing = tx.exec("SELECT user_id FROM entries WHERE id = $1", pqxx::params{in.id});
        if (!existing.empty()) {
            if (existing[0][0].as<std::string>() != userId)
                throw HttpError(409, "conflict", "Такий запис уже існує");
            return in.id;
        }
    }
    requireUniqueText(tx, userId, in.textEn, in.id);
    requireOwnImage(tx, userId, in.imageId);
    const auto id = tx.exec(
                          "INSERT INTO entries (id, user_id, kind, text_en, translations, transcription, part_of_speech, examples, notes, level, image_id) "
                          "VALUES (COALESCE(NULLIF($1, '')::uuid, gen_random_uuid()), $2, $3, $4, $5::text[], $6, $7, $8::jsonb, $9, $10, $11::uuid) RETURNING id",
                          pqxx::params{in.id, userId, in.kind, in.textEn, pgArray(in.translations), in.transcription, in.partOfSpeech,
                                       in.examplesJson, in.notes, in.level, in.imageId})
                        .one_row()[0].as<std::string>();
    setTags(tx, userId, id, in.tags);
    return id;
}

std::string entryJson(pqxx::work& tx, const std::string& userId, const std::string& id)
{
    const auto rows = tx.exec("SELECT " + kEntryJson + "::text FROM entries e WHERE e.id = $1 AND e.user_id = $2 AND e.deleted_at IS NULL",
                              pqxx::params{id, userId});
    if (rows.empty())
        throw HttpError(404, "not_found", "Запис не знайдено");
    return rows[0][0].as<std::string>();
}

std::string requireEntryId(const std::string& id)
{
    if (!isUuid(id))
        throw HttpError(404, "not_found", "Запис не знайдено");
    return id;
}

} // namespace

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
                if (tx.exec("SELECT 1 FROM entries WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL FOR UPDATE", pqxx::params{id, p.userId}).empty())
                    throw HttpError(404, "not_found", "Запис не знайдено");
                if (req.method == crow::HTTPMethod::DELETE) {
                    tx.exec("UPDATE entries SET deleted_at = now(), updated_at = now() WHERE id = $1", pqxx::params{id});
                    tx.commit();
                    return noContent();
                }
                const auto in = parseEntry(body(req)); // PUT replaces the whole entry
                requireUniqueText(tx, p.userId, in.textEn, id);
                requireOwnImage(tx, p.userId, in.imageId);
                tx.exec("UPDATE entries SET kind = $2, text_en = $3, translations = $4::text[], transcription = $5, part_of_speech = $6, "
                        "examples = $7::jsonb, notes = $8, level = $9, image_id = $10::uuid, updated_at = now() WHERE id = $1",
                        pqxx::params{id, in.kind, in.textEn, pgArray(in.translations), in.transcription, in.partOfSpeech, in.examplesJson,
                                     in.notes, in.level, in.imageId});
                setTags(tx, p.userId, id, in.tags);
                auto out = entryJson(tx, p.userId, id);
                tx.commit();
                return rawJson(200, out);
            });
        });
}

} // namespace dict::http
