#pragma once

#include <string>

namespace dict {

// Runtime configuration. Sources, in priority order: process environment, then an optional .env file.
struct Config {
    std::string env = "dev";                         // DICT_ENV: dev | prod
    std::string bindAddress = "0.0.0.0";             // DICT_HTTP_BIND
    int httpPort = 8090;                             // DICT_HTTP_PORT
    int httpThreads = 4;                             // DICT_HTTP_THREADS
    std::string databaseUrl = "postgresql://dict:dict@localhost:5434/dict"; // DICT_DB_URL
    int dbPoolSize = 6;                              // DICT_DB_POOL
    std::string migrationsDir = "../db/migrations";  // DICT_MIGRATIONS_DIR
    bool autoMigrate = true;                         // DICT_AUTO_MIGRATE
    std::string storageDir = "./storage";            // DICT_STORAGE_DIR
    std::string logLevel = "info";                   // DICT_LOG_LEVEL: debug | info | warn | error
    std::string jwtSecret;                           // DICT_JWT_SECRET: required in prod; random per start in dev if empty
    std::string publicUrl = "http://localhost:5190"; // DICT_PUBLIC_URL
    std::string googleClientId;                      // DICT_GOOGLE_CLIENT_ID: Web client ID for "Sign in with Google" (empty: off)
    std::string vapidSubject;                        // DICT_VAPID_SUBJECT: contact for push services (mailto: or https: URL); default DICT_PUBLIC_URL
    int reminderIntervalSec = 30;                    // DICT_REMINDER_INTERVAL: how often due reminders are checked (0: off)
    bool allowSignup = false;                        // DICT_ALLOW_SIGNUP: open sign-up; without it only the first user can register

    static Config load(const std::string& dotenvPath = ".env");
};

} // namespace dict
