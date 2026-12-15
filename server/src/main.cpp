#include "core/Config.h"
#include "core/Crypto.h"
#include "core/Db.h"
#include "core/Log.h"
#include "core/Migrator.h"
#include "http/Reminders.h"
#include "http/Routes.h"

#include <crow.h>

#include <filesystem>
#include <string>

using namespace dict;

// dict_server                 runs the API
// dict_server --migrate-only  applies migrations and exits
int main(int argc, char** argv)
{
    try {
        crypto::init();
        auto config = Config::load();
        log::threshold() = config.logLevel == "debug" ? log::Level::Debug
                         : config.logLevel == "warn"  ? log::Level::Warn
                         : config.logLevel == "error" ? log::Level::Error
                                                      : log::Level::Info;
        if (argc == 2 && std::string(argv[1]) == "--migrate-only") {
            DbPool pool(config.databaseUrl, 1);
            Migrator(pool, config.migrationsDir).migrate();
            return 0;
        }

        if (config.jwtSecret.empty()) {
            config.jwtSecret = crypto::randomToken(48);
            log::warn("main", "DICT_JWT_SECRET is not set: using a random secret, sessions end on restart");
        }
        log::info("main", std::string("Dictionary server ") + DICT_VERSION + " (" + config.env + ")");

        std::filesystem::create_directories(config.storageDir);
        DbPool pool(config.databaseUrl, config.dbPoolSize);
        log::info("db", "connected, pool size " + std::to_string(pool.size()));

        Migrator migrator(pool, config.migrationsDir);
        if (config.autoMigrate)
            migrator.migrate();

        http::Services services{config, pool, migrator, http::loadVapidKeys(pool)};
        crow::SimpleApp app;
        app.loglevel(crow::LogLevel::Warning);
        http::registerAuthRoutes(app, services);
        http::registerSettingsRoutes(app, services);
        http::registerEntryRoutes(app, services);
        http::registerPracticeRoutes(app, services);
        http::registerSyncRoutes(app, services);
        http::registerFileRoutes(app, services);
        http::registerPushRoutes(app, services);
        http::registerSystemRoutes(app, services); // last: owns the catch-all 404

        log::info("http", "listening on " + config.bindAddress + ":" + std::to_string(config.httpPort));
        http::ReminderJob reminders(services);
        reminders.start();
        app.bindaddr(config.bindAddress).port(config.httpPort).concurrency(config.httpThreads).run(); // blocks; Ctrl+C stops it
        reminders.stop();
        log::info("main", "stopped");
        return 0;
    } catch (const std::exception& e) {
        log::error("main", std::string("fatal: ") + e.what());
        return 1;
    }
}
