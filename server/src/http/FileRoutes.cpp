#include "auth/Auth.h"
#include "http/Api.h"
#include "http/Routes.h"

#include <filesystem>
#include <fstream>
#include <sstream>

namespace dict::http {

namespace {

constexpr std::size_t kMaxImage = 5 * 1024 * 1024;

// The type comes from the bytes, not from what the client says.
std::string sniffImage(const std::string& b)
{
    const auto starts = [&](std::string_view sig, std::size_t off = 0) { return b.size() >= off + sig.size() && b.compare(off, sig.size(), sig) == 0; };
    if (starts("\xFF\xD8\xFF"))
        return "image/jpeg";
    if (starts("\x89PNG\r\n\x1A\n"))
        return "image/png";
    if (starts("RIFF") && starts("WEBP", 8))
        return "image/webp";
    if (starts("GIF87a") || starts("GIF89a"))
        return "image/gif";
    return {};
}

std::filesystem::path filePath(const Config& config, const std::string& id)
{
    return std::filesystem::path(config.storageDir) / "files" / id;
}

} // namespace

void registerFileRoutes(crow::SimpleApp& app, Services& s)
{
    // Upload a picture: the raw bytes are the request body (no multipart). Returns {id, mime, size}.
    CROW_ROUTE(app, "/api/v1/files").methods(crow::HTTPMethod::POST)([&s](const crow::request& req) {
        return handle([&] {
            requireCsrf(req);
            const auto p = auth::authenticate(req, s.config, s.pool);
            if (req.body.empty())
                throw HttpError(400, "bad_request", "Порожній файл");
            if (req.body.size() > kMaxImage)
                throw HttpError(413, "too_large", "Картинка більша за 5 МБ");
            const auto mime = sniffImage(req.body);
            if (mime.empty())
                throw HttpError(415, "unsupported_type", "Підтримуються JPEG, PNG, WebP і GIF");

            auto conn = s.pool.acquire();
            pqxx::work tx(*conn);
            const auto id = tx.exec("INSERT INTO files (user_id, mime, size) VALUES ($1, $2, $3) RETURNING id",
                                    pqxx::params{p.userId, mime, static_cast<long long>(req.body.size())})
                                .one_row()[0].as<std::string>();
            const auto path = filePath(s.config, id);
            std::filesystem::create_directories(path.parent_path());
            {
                std::ofstream out(path, std::ios::binary);
                out.write(req.body.data(), static_cast<std::streamsize>(req.body.size()));
                if (!out)
                    throw std::runtime_error("cannot write " + path.string());
            }
            tx.commit();
            crow::json::wvalue res;
            res["id"] = id;
            res["mime"] = mime;
            res["size"] = static_cast<long long>(req.body.size());
            return json(201, res);
        });
    });

    CROW_ROUTE(app, "/api/v1/files/<string>").methods(crow::HTTPMethod::GET)([&s](const crow::request& req, const std::string& id) {
        return handle([&] {
            const auto p = auth::authenticate(req, s.config, s.pool);
            if (!isUuid(id))
                throw HttpError(404, "not_found", "Файл не знайдено");
            auto conn = s.pool.acquire();
            pqxx::read_transaction tx(*conn);
            const auto rows = tx.exec("SELECT mime FROM files WHERE id = $1 AND user_id = $2", pqxx::params{id, p.userId});
            if (rows.empty())
                throw HttpError(404, "not_found", "Файл не знайдено");
            std::ifstream in(filePath(s.config, id), std::ios::binary);
            if (!in)
                throw HttpError(404, "not_found", "Файл не знайдено");
            std::ostringstream ss;
            ss << in.rdbuf();
            crow::response res(200, ss.str());
            res.set_header("Content-Type", rows[0][0].as<std::string>());
            res.set_header("Cache-Control", "private, max-age=31536000, immutable"); // a file never changes; a new picture is a new id
            res.set_header("X-Content-Type-Options", "nosniff");
            return res;
        });
    });
}

} // namespace dict::http
