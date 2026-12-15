#include "http/Reminders.h"

#include "core/Crypto.h"
#include "core/Log.h"

#include <crow.h>

#include <chrono>
#include <vector>

namespace dict::http {

namespace {

// The user's time zone from settings when PostgreSQL knows it, otherwise UTC (as SQL, for $1 = user's settings jsonb).
const std::string kZone =
    "CASE WHEN EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = settings->'reminders'->>'tz') "
    "THEN settings->'reminders'->>'tz' ELSE 'UTC' END";

// Ukrainian plural: 1 слово, 2 слова, 5 слів (and 11 слів, 21 слово).
std::string ukPlural(long long n, const char* one, const char* few, const char* many)
{
    const auto d = n % 10, h = n % 100;
    const char* w = d == 1 && h != 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
    return std::to_string(n) + " " + w;
}

std::string enPlural(long long n, const char* one, const char* other)
{
    return std::to_string(n) + " " + (n == 1 ? one : other);
}

// settings.a.b as a string or number, with a fallback.
std::string str(const crow::json::rvalue& o, const char* a, const char* b, const std::string& fallback)
{
    if (o.t() != crow::json::type::Object || !o.has(a) || o[a].t() != crow::json::type::Object || !o[a].has(b))
        return fallback;
    const auto& v = o[a][b];
    return v.t() == crow::json::type::String ? std::string(v.s()) : fallback;
}

long long num(const crow::json::rvalue& o, const char* a, const char* b, long long fallback)
{
    if (o.t() != crow::json::type::Object || !o.has(a) || o[a].t() != crow::json::type::Object || !o[a].has(b))
        return fallback;
    const auto& v = o[a][b];
    return v.t() == crow::json::type::Number ? static_cast<long long>(v.d()) : fallback;
}

bool allowHttp(const Services& s, const std::string& endpoint)
{
    return s.config.env == "dev" && (endpoint.rfind("http://localhost:", 0) == 0 || endpoint.rfind("http://127.0.0.1:", 0) == 0);
}

std::string subject(const Services& s)
{
    if (!s.config.vapidSubject.empty())
        return s.config.vapidSubject;
    if (s.config.publicUrl.rfind("https://", 0) == 0)
        return s.config.publicUrl;
    return "mailto:dictionary@localhost";
}

} // namespace

webpush::Keys loadVapidKeys(DbPool& pool)
{
    auto conn = pool.acquire();
    pqxx::work tx(*conn);
    auto read = [&] {
        return tx.exec("SELECT (SELECT value FROM server_keys WHERE name = 'vapid_public'), "
                       "(SELECT value FROM server_keys WHERE name = 'vapid_private')").one_row();
    };
    auto row = read();
    if (row[0].is_null() || row[1].is_null()) {
        const auto k = webpush::generateKeys();
        // two servers starting at once: the first insert wins, both read it back
        tx.exec("INSERT INTO server_keys (name, value) VALUES ('vapid_public', $1), ('vapid_private', $2) ON CONFLICT (name) DO NOTHING",
                pqxx::params{crypto::base64UrlEncode(k.publicKey), crypto::base64UrlEncode(k.privateKey)});
        row = read();
        log::info("push", "made a new VAPID key pair");
    }
    tx.commit();
    webpush::Keys keys;
    if (!crypto::base64UrlDecode(row[0].as<std::string>(), keys.publicKey) || !crypto::base64UrlDecode(row[1].as<std::string>(), keys.privateKey))
        throw std::runtime_error("server_keys: VAPID keys are damaged");
    return keys;
}

Message reminderMessage(pqxx::work& tx, const std::string& userId)
{
    const auto row = tx.exec(
        "WITH u AS (SELECT COALESCE((SELECT settings FROM user_settings WHERE user_id = $1), '{}'::jsonb) AS settings), "
        "z AS (SELECT settings, " + kZone + " AS tz FROM u), "
        "d AS (SELECT settings, date_trunc('day', now() AT TIME ZONE tz) AT TIME ZONE tz AS day_start FROM z) "
        "SELECT settings::text, "
        " (SELECT count(*) FROM entries e WHERE e.user_id = $1 AND e.deleted_at IS NULL AND e.created_at >= d.day_start), "
        " (SELECT count(*) FROM review_log r WHERE r.user_id = $1 AND r.reviewed_at >= d.day_start), "
        " (SELECT COALESCE(sum(LEAST(r.duration_ms, 300000)), 0) FROM review_log r WHERE r.user_id = $1 AND r.reviewed_at >= d.day_start), "
        " (SELECT count(*) FROM cards c JOIN entries e ON e.id = c.entry_id WHERE c.user_id = $1 AND e.deleted_at IS NULL AND c.due <= now()) "
        "FROM d",
        pqxx::params{userId}).one_row();
    const auto settings = crow::json::load(row[0].as<std::string>());
    const auto added = row[1].as<long long>(), reviews = row[2].as<long long>(), minutes = row[3].as<long long>() / 60000,
               due = row[4].as<long long>();

    // the same defaults as the web app's settings model
    auto kind = str(settings, "goal", "kind", "new");
    if (kind != "new" && kind != "reviews" && kind != "minutes")
        kind = "new";
    const auto target = num(settings, "goal", kind.c_str(), kind == "new" ? 10 : kind == "reviews" ? 50 : 15);
    const auto done = kind == "new" ? added : kind == "reviews" ? reviews : minutes;
    const auto left = std::max(0LL, target - done);
    const bool uk = str(settings, "ui", "locale", "uk") != "en";

    Message m;
    m.goalMet = left == 0;
    std::vector<std::string> parts;
    if (uk) {
        m.title = "Час для англійської";
        if (m.goalMet)
            parts.push_back("Ціль на сьогодні виконано");
        else
            parts.push_back("До цілі ще " + (kind == "new" ? ukPlural(left, "слово", "слова", "слів")
                                           : kind == "reviews" ? ukPlural(left, "відповідь", "відповіді", "відповідей")
                                                               : ukPlural(left, "хвилина", "хвилини", "хвилин")));
        if (due > 0)
            parts.push_back("на повторення: " + ukPlural(due, "картка", "картки", "карток"));
    } else {
        m.title = "Time for English";
        if (m.goalMet)
            parts.push_back("Today's goal is done");
        else
            parts.push_back((kind == "new" ? enPlural(left, "word", "words") : kind == "reviews" ? enPlural(left, "answer", "answers")
                                                                                                  : enPlural(left, "minute", "minutes"))
                            + " to go today");
        if (due > 0)
            parts.push_back(enPlural(due, "card", "cards") + " to review");
    }
    for (std::size_t i = 0; i < parts.size(); ++i)
        m.body += (i ? " · " : "") + parts[i];
    return m;
}

std::string reminderPayload(const Message& m)
{
    crow::json::wvalue p;
    p["title"] = m.title;
    p["body"] = m.body;
    p["url"] = "/train";
    p["tag"] = "reminder";
    return p.dump();
}

SendStats sendToUser(Services& s, const std::string& userId, const std::string& payload)
{
    std::vector<webpush::Subscription> subs;
    {
        auto conn = s.pool.acquire();
        pqxx::work tx(*conn);
        for (const auto& r : tx.exec("SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1", pqxx::params{userId}))
            subs.push_back({r[0].as<std::string>(), r[1].as<std::string>(), r[2].as<std::string>()});
        tx.commit();
    }
    SendStats st;
    for (const auto& sub : subs) {
        webpush::Result r;
        try {
            r = webpush::send(s.vapid, subject(s), sub, payload, allowHttp(s, sub.endpoint));
        } catch (const std::exception& e) {
            log::warn("push", std::string("not sent: ") + e.what());
        }
        auto conn = s.pool.acquire();
        pqxx::work tx(*conn);
        if (r.status >= 200 && r.status < 300) {
            st.sent++;
            tx.exec("UPDATE push_subscriptions SET last_ok_at = now(), failures = 0 WHERE endpoint = $1", pqxx::params{sub.endpoint});
        } else if (r.status == 404 || r.status == 410) {
            // the browser unsubscribed or the subscription expired
            st.removed++;
            tx.exec("DELETE FROM push_subscriptions WHERE endpoint = $1", pqxx::params{sub.endpoint});
        } else {
            st.failed++;
            log::warn("push", "push service answered " + std::to_string(r.status) + ": " + r.body.substr(0, 200));
            // a browser that keeps failing for weeks is dropped
            tx.exec("DELETE FROM push_subscriptions WHERE endpoint = $1 AND failures >= 20", pqxx::params{sub.endpoint});
            tx.exec("UPDATE push_subscriptions SET failures = failures + 1 WHERE endpoint = $1", pqxx::params{sub.endpoint});
        }
        tx.commit();
    }
    return st;
}

int ReminderJob::runOnce()
{
    struct Due { std::string userId, day; bool onlyIfBehind; };
    std::vector<Due> due;
    {
        auto conn = s_.pool.acquire();
        pqxx::work tx(*conn);
        const auto rows = tx.exec(
            "WITH z AS ("
            "  SELECT us.user_id, us.settings, " + kZone + " AS tz FROM user_settings us "
            "  WHERE us.settings->'reminders'->>'enabled' = 'true' "
            "    AND EXISTS (SELECT 1 FROM push_subscriptions p WHERE p.user_id = us.user_id)), "
            "l AS ("
            "  SELECT user_id, settings, now() AT TIME ZONE tz AS local_now, "
            "    CASE WHEN settings->'reminders'->>'time' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' "
            "         THEN (settings->'reminders'->>'time')::time ELSE time '19:00' END AS at FROM z) "
            "SELECT user_id, local_now::date::text, COALESCE(settings->'reminders'->>'onlyIfBehind', 'true') <> 'false' FROM l "
            "WHERE local_now >= local_now::date + at AND local_now < local_now::date + at + interval '3 hours' "
            "  AND (jsonb_typeof(settings->'reminders'->'days') IS DISTINCT FROM 'array' "
            "       OR settings->'reminders'->'days' @> to_jsonb(extract(dow FROM local_now)::int)) "
            "  AND NOT EXISTS (SELECT 1 FROM reminders_sent r WHERE r.user_id = l.user_id AND r.day = local_now::date)");
        for (const auto& r : rows)
            due.push_back({r[0].as<std::string>(), r[1].as<std::string>(), r[2].as<bool>()});
        tx.commit();
    }
    int reminded = 0;
    for (const auto& d : due) {
        Message m;
        {
            auto conn = s_.pool.acquire();
            pqxx::work tx(*conn);
            // claim the day first: another server process (or a slow pass) will not send it twice
            if (tx.exec("INSERT INTO reminders_sent (user_id, day) VALUES ($1, $2::date) ON CONFLICT DO NOTHING RETURNING 1",
                        pqxx::params{d.userId, d.day}).empty())
                continue;
            m = reminderMessage(tx, d.userId);
            tx.commit();
        }
        if (d.onlyIfBehind && m.goalMet)
            continue; // done for today without a reminder
        const auto st = sendToUser(s_, d.userId, reminderPayload(m));
        log::info("push", "reminder: sent " + std::to_string(st.sent) + ", failed " + std::to_string(st.failed)
                          + ", removed " + std::to_string(st.removed));
        reminded++;
    }
    return reminded;
}

void ReminderJob::start()
{
    if (s_.config.reminderIntervalSec <= 0) {
        log::info("push", "reminders are off (DICT_REMINDER_INTERVAL=0)");
        return;
    }
    thread_ = std::thread([this] {
        const auto every = std::chrono::seconds(s_.config.reminderIntervalSec);
        std::unique_lock lock(mutex_);
        while (!stopping_) {
            lock.unlock();
            try {
                runOnce();
            } catch (const std::exception& e) {
                log::error("push", std::string("reminder pass failed: ") + e.what());
            }
            lock.lock();
            wake_.wait_for(lock, every, [this] { return stopping_; });
        }
    });
}

void ReminderJob::stop()
{
    {
        std::lock_guard lock(mutex_);
        stopping_ = true;
    }
    wake_.notify_all();
    if (thread_.joinable())
        thread_.join();
}

} // namespace dict::http
