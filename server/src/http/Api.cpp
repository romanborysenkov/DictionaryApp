#include "http/Api.h"

#include "core/Log.h"

#include <pqxx/pqxx>

#include <algorithm>
#include <cctype>
#include <regex>

namespace dict::http {

crow::response json(int status, const crow::json::wvalue& body)
{
    if (status == 422) // Crow's status table has no 422 and would send 500; validation errors go out as 400 (the code field says which)
        status = 400;
    crow::response res(status, body.dump());
    res.set_header("Content-Type", "application/json; charset=utf-8");
    res.set_header("Cache-Control", "no-store");
    return res;
}

crow::response error(int status, const std::string& code, const std::string& message)
{
    crow::json::wvalue b;
    b["error"]["code"] = code;
    b["error"]["message"] = message;
    return json(status, b);
}

crow::response noContent() { return crow::response(204); }

crow::response rawJson(int status, const std::string& body)
{
    crow::response res(status, body);
    res.set_header("Content-Type", "application/json; charset=utf-8");
    res.set_header("Cache-Control", "no-store");
    return res;
}

crow::response handle(const std::function<crow::response()>& fn)
{
    try {
        return fn();
    } catch (const HttpError& e) {
        return error(e.status, e.code, e.what());
    } catch (const pqxx::unique_violation& e) {
        log::warn("http", std::string("unique violation: ") + e.what());
        return error(409, "conflict", "Такий запис уже існує");
    } catch (const pqxx::foreign_key_violation& e) {
        log::warn("http", std::string("fk violation: ") + e.what());
        return error(422, "invalid_reference", "Посилання на неіснуючий запис");
    } catch (const pqxx::check_violation& e) {
        log::warn("http", std::string("check violation: ") + e.what());
        return error(422, "invalid_value", "Недопустиме значення");
    } catch (const pqxx::integrity_constraint_violation& e) {
        log::warn("http", std::string("constraint: ") + e.what());
        return error(422, "invalid_value", "Недопустиме значення");
    } catch (const pqxx::data_exception& e) {
        log::warn("http", std::string("data exception: ") + e.what());
        return error(400, "bad_request", "Некоректні дані");
    } catch (const std::exception& e) {
        log::error("http", std::string("unhandled: ") + e.what());
        return error(500, "internal", "Внутрішня помилка сервера");
    }
}

crow::json::rvalue body(const crow::request& req)
{
    auto b = crow::json::load(req.body);
    if (!b || b.t() != crow::json::type::Object)
        throw HttpError(400, "bad_json", "Очікується JSON-обʼєкт");
    return b;
}

std::string reqString(const crow::json::rvalue& b, const char* key, std::size_t maxLen)
{
    auto v = optString(b, key, maxLen);
    if (!v || v->empty())
        throw HttpError(422, "missing_field", std::string("Поле «") + key + "» обовʼязкове");
    return *v;
}

std::optional<std::string> optString(const crow::json::rvalue& b, const char* key, std::size_t maxLen)
{
    if (!b.has(key) || b[key].t() == crow::json::type::Null)
        return std::nullopt;
    if (b[key].t() != crow::json::type::String)
        throw HttpError(422, "invalid_field", std::string("Поле «") + key + "» має бути рядком");
    std::string v = b[key].s();
    const auto first = v.find_first_not_of(" \t\r\n");
    const auto last = v.find_last_not_of(" \t\r\n");
    v = first == std::string::npos ? std::string() : v.substr(first, last - first + 1);
    if (v.size() > maxLen)
        throw HttpError(422, "too_long", std::string("Поле «") + key + "» задовге");
    return v;
}

std::vector<std::string> stringList(const crow::json::rvalue& b, const char* key)
{
    std::vector<std::string> out;
    if (!b.has(key) || b[key].t() == crow::json::type::Null)
        return out;
    if (b[key].t() != crow::json::type::List)
        throw HttpError(422, "invalid_field", std::string("Поле «") + key + "» має бути списком");
    for (const auto& item : b[key].lo()) {
        if (item.t() != crow::json::type::String)
            throw HttpError(422, "invalid_field", std::string("Поле «") + key + "» має містити рядки");
        out.push_back(item.s());
    }
    return out;
}

long long optInt(const crow::json::rvalue& b, const char* key, long long fallback, long long min, long long max)
{
    if (!b.has(key) || b[key].t() == crow::json::type::Null)
        return fallback;
    if (b[key].t() != crow::json::type::Number)
        throw HttpError(422, "invalid_field", std::string("Поле «") + key + "» має бути числом");
    const auto v = b[key].i();
    if (v < min || v > max)
        throw HttpError(422, "out_of_range", std::string("Поле «") + key + "» поза допустимими межами");
    return v;
}

std::string queryParam(const crow::request& req, const char* key)
{
    const char* v = req.url_params.get(key);
    return v ? std::string(v) : std::string();
}

std::string likePattern(const std::string& needle)
{
    std::string out = "%";
    for (char c : needle) {
        if (c == '%' || c == '_' || c == '\\')
            out += '\\';
        out += c;
    }
    return out + "%";
}

std::string normalizeEmail(const std::string& email)
{
    std::string e = email;
    e.erase(std::remove_if(e.begin(), e.end(), [](unsigned char c) { return std::isspace(c); }), e.end());
    std::transform(e.begin(), e.end(), e.begin(), [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
    static const std::regex shape(R"(^[^@\s]+@[^@\s]+\.[^@\s]+$)");
    if (e.size() > 254 || !std::regex_match(e, shape))
        throw HttpError(422, "invalid_email", "Некоректна адреса email");
    return e;
}

void requireCsrf(const crow::request& req)
{
    if (req.get_header_value("X-Dict-CSRF") != "1")
        throw HttpError(403, "csrf", "Запит відхилено (відсутній захисний заголовок)");
}

std::string cookie(const crow::request& req, const std::string& name)
{
    const auto header = req.get_header_value("Cookie");
    std::size_t pos = 0;
    while (pos < header.size()) {
        auto end = header.find(';', pos);
        if (end == std::string::npos)
            end = header.size();
        auto part = header.substr(pos, end - pos);
        const auto start = part.find_first_not_of(' ');
        if (start != std::string::npos)
            part = part.substr(start);
        const auto eq = part.find('=');
        if (eq != std::string::npos && part.substr(0, eq) == name)
            return part.substr(eq + 1);
        pos = end + 1;
    }
    return {};
}

void setCookie(crow::response& res, const std::string& name, const std::string& value, const std::string& path, long long maxAgeSec, bool secure)
{
    res.add_header("Set-Cookie", name + "=" + value + "; Path=" + path + "; Max-Age=" + std::to_string(maxAgeSec) +
                                     "; HttpOnly; SameSite=Strict" + (secure ? "; Secure" : ""));
}

void clearCookie(crow::response& res, const std::string& name, const std::string& path, bool secure)
{
    setCookie(res, name, "", path, 0, secure);
}

std::string clientIp(const crow::request& req)
{
    const auto fwd = req.get_header_value("X-Forwarded-For");
    if (!fwd.empty())
        return fwd.substr(0, fwd.find(','));
    return req.remote_ip_address;
}

std::string pgArray(const std::vector<std::string>& items)
{
    std::string out = "{";
    for (std::size_t i = 0; i < items.size(); ++i) {
        if (i)
            out += ',';
        out += '"';
        for (char c : items[i]) {
            if (c == '"' || c == '\\')
                out += '\\';
            out += c;
        }
        out += '"';
    }
    return out + "}";
}

bool isUuid(const std::string& s)
{
    static const std::regex re(R"(^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$)");
    return std::regex_match(s, re);
}

} // namespace dict::http
