#pragma once

#include "core/Config.h"
#include "core/Db.h"
#include "core/Migrator.h"
#include "core/WebPush.h"

#include <crow.h>

namespace dict::http {

struct Services {
    const Config& config;
    DbPool& pool;
    Migrator& migrator;
    webpush::Keys vapid; // Web Push key pair (loadVapidKeys)
};

void registerAuthRoutes(crow::SimpleApp& app, Services& s);     // /auth/*, /me
void registerSettingsRoutes(crow::SimpleApp& app, Services& s); // /settings
void registerEntryRoutes(crow::SimpleApp& app, Services& s);    // /entries
void registerFileRoutes(crow::SimpleApp& app, Services& s);     // /files (pictures)
void registerPracticeRoutes(crow::SimpleApp& app, Services& s); // /cards, /reviews (spaced repetition)
void registerSyncRoutes(crow::SimpleApp& app, Services& s);     // /sync (offline devices)
void registerPushRoutes(crow::SimpleApp& app, Services& s);     // /push (reminder subscriptions)
void registerSystemRoutes(crow::SimpleApp& app, Services& s);   // /health, /meta, catch-all 404 (register last)

} // namespace dict::http
