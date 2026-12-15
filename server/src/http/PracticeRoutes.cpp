#include "auth/Auth.h"
#include "http/Api.h"
#include "http/Routes.h"

#include <cmath>
#include <regex>

namespace dict::http {

namespace {

// Card states as JSON, built in SQL. Expects the card as `c`.
const std::string kCardJson =
    "json_build_object('entry_id', c.entry_id, 'direction', c.direction, 'state', c.state, 'stability', c.stability, "
    "'difficulty', c.difficulty, 'reps', c.reps, 'lapses', c.lapses, "
    "'due', to_char(c.due AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'), "
    "'last_review', to_char(c.last_review AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'), "
    "'created_at', to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'))";

struct Review {
    std::string id, entryId, direction, mode, reviewedAt;
    int rating = 0;
    long long durationMs = 0;
    std::string state, due, lastReview;
    double stability = 0, difficulty = 0;
    long long reps = 0, lapses = 0;
};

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
    if (r.mode != "flashcard" && r.mode != "type" && r.mode != "choice" && r.mode != "listen")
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

} // namespace

void registerPracticeRoutes(crow::SimpleApp& app, Services& s)
{
    // All cards of the user's live entries: the client builds practice sessions from them.
    CROW_ROUTE(app, "/api/v1/cards").methods(crow::HTTPMethod::GET)([&s](const crow::request& req) {
        return handle([&] {
            const auto p = auth::authenticate(req, s.config, s.pool);
            auto conn = s.pool.acquire();
            pqxx::work tx(*conn);
            const auto row = tx.exec("SELECT json_build_object('items', COALESCE(json_agg(" + kCardJson + " ORDER BY c.due), '[]'::json))::text "
                                     "FROM cards c JOIN entries e ON e.id = c.entry_id WHERE c.user_id = $1 AND e.deleted_at IS NULL",
                                     pqxx::params{p.userId})
                                 .one_row();
            tx.commit();
            return rawJson(200, row[0].as<std::string>());
        });
    });

    // Answers, each with the card's state after it (the client runs the scheduler). Up to 500 at a time, so answers
    // given offline can be sent together. A resent answer (same id) is ignored; an older answer never overwrites a
    // newer card state. Answers for deleted or unknown entries are skipped.
    CROW_ROUTE(app, "/api/v1/reviews").methods(crow::HTTPMethod::POST)([&s](const crow::request& req) {
        return handle([&] {
            requireCsrf(req);
            const auto p = auth::authenticate(req, s.config, s.pool);
            const auto b = body(req);
            if (!b.has("items") || b["items"].t() != crow::json::type::List)
                throw HttpError(422, "invalid_field", "Поле «items» має бути списком");
            const auto& items = b["items"].lo();
            if (items.empty() || items.size() > 500)
                throw HttpError(422, "out_of_range", "За раз можна надіслати від 1 до 500 відповідей");
            std::vector<Review> reviews;
            for (std::size_t i = 0; i < items.size(); ++i) {
                if (items[i].t() != crow::json::type::Object)
                    throw HttpError(422, "invalid_field", "Відповідь " + std::to_string(i + 1) + ": очікується обʼєкт");
                try {
                    reviews.push_back(parseReview(items[i]));
                } catch (const HttpError& e) {
                    throw HttpError(e.status, e.code, "Відповідь " + std::to_string(i + 1) + ": " + e.what());
                }
            }

            auto conn = s.pool.acquire();
            pqxx::work tx(*conn);
            int accepted = 0, duplicates = 0, skipped = 0;
            for (const auto& r : reviews) {
                if (tx.exec("SELECT 1 FROM entries WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL", pqxx::params{r.entryId, p.userId}).empty()) {
                    ++skipped;
                    continue;
                }
                const auto ins = tx.exec("INSERT INTO review_log (id, user_id, entry_id, direction, rating, mode, reviewed_at, duration_ms) "
                                         "VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8) ON CONFLICT (id) DO NOTHING RETURNING 1",
                                         pqxx::params{r.id, p.userId, r.entryId, r.direction, r.rating, r.mode, r.reviewedAt, r.durationMs});
                if (ins.empty()) {
                    ++duplicates;
                    continue;
                }
                tx.exec("INSERT INTO cards (entry_id, direction, user_id, state, stability, difficulty, due, last_review, reps, lapses, created_at) "
                        "VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8::timestamptz, $9, $10, $11::timestamptz) "
                        "ON CONFLICT (entry_id, direction) DO UPDATE SET state = excluded.state, stability = excluded.stability, "
                        "  difficulty = excluded.difficulty, due = excluded.due, last_review = excluded.last_review, reps = excluded.reps, "
                        "  lapses = excluded.lapses, created_at = LEAST(cards.created_at, excluded.created_at) "
                        "WHERE cards.last_review <= excluded.last_review",
                        pqxx::params{r.entryId, r.direction, p.userId, r.state, r.stability, r.difficulty, r.due, r.lastReview, r.reps,
                                     r.lapses, r.reviewedAt});
                // An answer that arrives late (from another device) can still be the first one.
                tx.exec("UPDATE cards SET created_at = $3::timestamptz WHERE entry_id = $1 AND direction = $2 AND created_at > $3::timestamptz",
                        pqxx::params{r.entryId, r.direction, r.reviewedAt});
                ++accepted;
            }
            tx.commit();
            crow::json::wvalue out;
            out["accepted"] = accepted;
            out["duplicates"] = duplicates;
            out["skipped"] = skipped;
            return json(200, out);
        });
    });
}

} // namespace dict::http
