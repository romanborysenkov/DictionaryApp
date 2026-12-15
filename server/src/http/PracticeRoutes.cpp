#include "auth/Auth.h"
#include "http/Api.h"
#include "http/Routes.h"
#include "http/Store.h"

#include <cmath>
#include <regex>

namespace dict::http {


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
            lockUserData(tx, p.userId, true);
            int accepted = 0, duplicates = 0, skipped = 0;
            for (const auto& r : reviews) {
                switch (applyReview(tx, p.userId, r)) {
                case ReviewResult::Accepted: ++accepted; break;
                case ReviewResult::Duplicate: ++duplicates; break;
                case ReviewResult::Skipped: ++skipped; break;
                }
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
