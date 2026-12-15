#include "http/Store.h"

#include "http/Api.h"

#include <algorithm>
#include <cmath>
#include <regex>
#include <set>

namespace dict::http {

// One entry as JSON, built in SQL. Expects the entry as `e`.
extern const std::string kEntryJson;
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

extern const std::set<std::string> kKinds;
const std::set<std::string> kKinds = {"word", "phrase", "phrasal_verb", "idiom"};
const std::set<std::string> kLevels = {"A1", "A2", "B1", "B2", "C1", "C2"};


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


// Card states as JSON, built in SQL. Expects the card as `c`.
extern const std::string kCardJson;
const std::string kCardJson =
    "json_build_object('entry_id', c.entry_id, 'direction', c.direction, 'state', c.state, 'stability', c.stability, "
    "'difficulty', c.difficulty, 'reps', c.reps, 'lapses', c.lapses, "
    "'due', to_char(c.due AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'), "
    "'last_review', to_char(c.last_review AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'), "
    "'created_at', to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'))";


// ISO 8601 UTC time as the client sends it (toISOString), e.g. 2026-12-15T10:20:30.123Z.
std::string isoTime(const crow::json::rvalue& b, const char* key)
{
    static const std::regex re(R"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z)");
    const auto v = reqString(b, key, 40);
    if (!std::regex_match(v, re))
        throw HttpError(400, "invalid_field", std::string("Поле «") + key + "» має бути часом ISO 8601 (UTC)");
    return v;
}

double number(const crow::json::rvalue& b, const char* key, double min, double max)
{
    if (!b.has(key) || b[key].t() != crow::json::type::Number)
        throw HttpError(400, "invalid_field", std::string("Поле «") + key + "» має бути числом");
    const double v = b[key].d();
    if (!std::isfinite(v) || v < min || v > max)
        throw HttpError(400, "out_of_range", std::string("Поле «") + key + "» поза межами");
    return v;
}

Review parseReview(const crow::json::rvalue& b)
{
    Review r;
    r.id = reqString(b, "id", 36);
    r.entryId = reqString(b, "entry_id", 36);
    if (!isUuid(r.id) || !isUuid(r.entryId))
        throw HttpError(400, "invalid_field", "id і entry_id мають бути UUID");
    r.direction = reqString(b, "direction", 10);
    if (r.direction != "en_uk" && r.direction != "uk_en")
        throw HttpError(400, "invalid_field", "Невідомий напрямок");
    r.mode = reqString(b, "mode", 20);
    static const std::set<std::string> kModes{"flashcard", "type", "choice", "listen", "pairs", "build", "cloze"};
    if (!kModes.contains(r.mode))
        throw HttpError(400, "invalid_field", "Невідомий режим");
    r.rating = static_cast<int>(optInt(b, "rating", 0, 1, 4));
    if (r.rating == 0)
        throw HttpError(400, "invalid_field", "Оцінка має бути від 1 до 4");
    r.reviewedAt = isoTime(b, "reviewed_at");
    r.durationMs = optInt(b, "duration_ms", 0, 0, 3'600'000);
    if (!b.has("card") || b["card"].t() != crow::json::type::Object)
        throw HttpError(400, "invalid_field", "Поле «card» має бути обʼєктом");
    const auto& c = b["card"];
    r.state = reqString(c, "state", 20);
    if (r.state != "learning" && r.state != "review" && r.state != "relearning")
        throw HttpError(400, "invalid_field", "Невідомий стан картки");
    r.stability = number(c, "stability", 0.001, 100000);
    r.difficulty = number(c, "difficulty", 1, 10);
    r.due = isoTime(c, "due");
    r.lastReview = isoTime(c, "last_review");
    r.reps = optInt(c, "reps", 0, 0, 1'000'000);
    r.lapses = optInt(c, "lapses", 0, 0, 1'000'000);
    return r;
}


void lockUserData(pqxx::work& tx, const std::string& userId, bool exclusive)
{
    tx.exec(exclusive ? "SELECT pg_advisory_xact_lock(hashtextextended($1, 7))" : "SELECT pg_advisory_xact_lock_shared(hashtextextended($1, 7))",
            pqxx::params{userId});
}

void updateEntry(pqxx::work& tx, const std::string& userId, const std::string& id, const EntryInput& in)
{
    requireUniqueText(tx, userId, in.textEn, id);
    requireOwnImage(tx, userId, in.imageId);
    tx.exec("UPDATE entries SET kind = $2, text_en = $3, translations = $4::text[], transcription = $5, part_of_speech = $6, "
            "examples = $7::jsonb, notes = $8, level = $9, image_id = $10::uuid, updated_at = now() WHERE id = $1",
            pqxx::params{id, in.kind, in.textEn, pgArray(in.translations), in.transcription, in.partOfSpeech, in.examplesJson,
                         in.notes, in.level, in.imageId});
    setTags(tx, userId, id, in.tags);
}

ReviewResult applyReview(pqxx::work& tx, const std::string& userId, const Review& r)
{
    if (tx.exec("SELECT 1 FROM entries WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL", pqxx::params{r.entryId, userId}).empty())
        return ReviewResult::Skipped;
    const auto ins = tx.exec("INSERT INTO review_log (id, user_id, entry_id, direction, rating, mode, reviewed_at, duration_ms) "
                             "VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8) ON CONFLICT (id) DO NOTHING RETURNING 1",
                             pqxx::params{r.id, userId, r.entryId, r.direction, r.rating, r.mode, r.reviewedAt, r.durationMs});
    if (ins.empty())
        return ReviewResult::Duplicate;
    tx.exec("INSERT INTO cards (entry_id, direction, user_id, state, stability, difficulty, due, last_review, reps, lapses, created_at) "
            "VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8::timestamptz, $9, $10, $11::timestamptz) "
            "ON CONFLICT (entry_id, direction) DO UPDATE SET state = excluded.state, stability = excluded.stability, "
            "  difficulty = excluded.difficulty, due = excluded.due, last_review = excluded.last_review, reps = excluded.reps, "
            "  lapses = excluded.lapses "
            "WHERE cards.last_review <= excluded.last_review",
            pqxx::params{r.entryId, r.direction, userId, r.state, r.stability, r.difficulty, r.due, r.lastReview, r.reps, r.lapses, r.reviewedAt});
    // An answer that arrives late (from another device) can still be the first one.
    tx.exec("UPDATE cards SET created_at = $3::timestamptz WHERE entry_id = $1 AND direction = $2 AND created_at > $3::timestamptz",
            pqxx::params{r.entryId, r.direction, r.reviewedAt});
    return ReviewResult::Accepted;
}

} // namespace dict::http
