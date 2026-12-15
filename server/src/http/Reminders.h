#pragma once

#include "core/WebPush.h"
#include "http/Routes.h"

#include <pqxx/pqxx>

#include <atomic>
#include <condition_variable>
#include <mutex>
#include <string>
#include <thread>

namespace dict::http {

// The server's VAPID key pair: made on first start and kept in server_keys.
webpush::Keys loadVapidKeys(DbPool& pool);

// The reminder text for a user right now, in their interface language: what is left of today's goal and how many
// cards are due. Days are the user's local days (settings.reminders.tz).
struct Message {
    std::string title;
    std::string body;
    bool goalMet = false;
};
Message reminderMessage(pqxx::work& tx, const std::string& userId);

// Sends a payload to every browser of the user. Browsers the push service no longer knows (404/410) are removed.
struct SendStats {
    int sent = 0;
    int failed = 0;
    int removed = 0;
};
SendStats sendToUser(Services& s, const std::string& userId, const std::string& payload);

std::string reminderPayload(const Message& m);

// Every `interval` seconds: users whose reminder time has come (within 3 hours, on a chosen weekday, not yet sent
// today, and with the goal not met if they asked for that) get one reminder.
class ReminderJob {
public:
    explicit ReminderJob(Services& s) : s_(s) {}
    ~ReminderJob() { stop(); }
    void start();
    void stop();
    int runOnce(); // one pass; returns how many users were reminded

private:
    Services& s_;
    std::thread thread_;
    std::mutex mutex_;
    std::condition_variable wake_;
    bool stopping_ = false;
};

} // namespace dict::http
