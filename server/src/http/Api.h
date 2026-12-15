#pragma once

#include "core/Config.h"
#include "core/Db.h"

#include <crow.h>

#include <functional>
#include <optional>
#include <stdexcept>
#include <string>
#include <vector>

namespace dict::http {

// Thrown by handlers; handle() turns it into {"error": {"code", "message"}} with the given status.
struct HttpError : std::runtime_error {
    int status;
    std::string code;
    HttpError(int s, std::string c, const std::string& message) : std::runtime_error(message), status(s), code(std::move(c)) {}
};

crow::response json(int status, const crow::json::wvalue& body);
crow::response error(int status, const std::string& code, const std::string& message);
crow::response noContent();
crow::response rawJson(int status, const std::string& body); // body is already JSON text (built in SQL)

// Runs a handler, mapping HttpError / constraint violations / unexpected exceptions to JSON errors.
crow::response handle(const std::function<crow::response()>& fn);

// Request body helpers (400 with a field-specific message on bad input).
crow::json::rvalue body(const crow::request& req);
std::string reqString(const crow::json::rvalue& b, const char* key, std::size_t maxLen = 200);
std::optional<std::string> optString(const crow::json::rvalue& b, const char* key, std::size_t maxLen = 2000);
std::vector<std::string> stringList(const crow::json::rvalue& b, const char* key);
long long optInt(const crow::json::rvalue& b, const char* key, long long fallback, long long min, long long max);
std::string queryParam(const crow::request& req, const char* key); // "" when absent
std::string likePattern(const std::string& needle);                 // %needle% with LIKE wildcards escaped
std::string normalizeEmail(const std::string& email); // trims, lower-cases, validates shape

// Mutating requests must carry X-Dict-CSRF: 1 (a custom header cannot be sent cross-site without CORS).
void requireCsrf(const crow::request& req);

std::string cookie(const crow::request& req, const std::string& name);
void setCookie(crow::response& res, const std::string& name, const std::string& value, const std::string& path, long long maxAgeSec, bool secure);
void clearCookie(crow::response& res, const std::string& name, const std::string& path, bool secure);
std::string clientIp(const crow::request& req);

// Postgres array literal for uuid[]/text[] parameters: {"a","b"}.
std::string pgArray(const std::vector<std::string>& items);
bool isUuid(const std::string& s);

} // namespace dict::http
