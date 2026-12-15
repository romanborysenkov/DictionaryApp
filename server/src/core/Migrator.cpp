#include "core/Migrator.h"

#include "core/Log.h"

#include <algorithm>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <sstream>
#include <stdexcept>

namespace dict {
namespace {

constexpr long long kAdvisoryLockKey = 7310152026; // arbitrary, unique to Dictionary migrations

std::string readFile(const std::filesystem::path& path)
{
    std::ifstream in(path, std::ios::binary);
    if (!in)
        throw std::runtime_error("cannot read migration " + path.string());
    std::ostringstream ss;
    ss << in.rdbuf();
    return ss.str();
}

// FNV-1a, enough to notice that an applied migration file was edited afterwards.
std::string checksum(const std::string& data)
{
    std::uint64_t h = 1469598103934665603ULL;
    for (unsigned char c : data) {
        h ^= c;
        h *= 1099511628211ULL;
    }
    std::ostringstream ss;
    ss << std::hex << h;
    return ss.str();
}

} // namespace

std::vector<std::string> Migrator::migrate()
{
    namespace fs = std::filesystem;
    if (!fs::is_directory(dir_))
        throw std::runtime_error("migrations directory not found: " + dir_);

    std::vector<fs::path> files;
    for (const auto& entry : fs::directory_iterator(dir_))
        if (entry.is_regular_file() && entry.path().extension() == ".sql")
            files.push_back(entry.path());
    std::sort(files.begin(), files.end());

    auto conn = pool_.acquire();
    {
        pqxx::nontransaction tx(*conn);
        tx.exec("CREATE TABLE IF NOT EXISTS schema_migrations ("
                " version text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())");
        tx.exec("SELECT pg_advisory_lock(" + std::to_string(kAdvisoryLockKey) + ")");
    }

    std::vector<std::string> done;
    try {
        for (const auto& path : files) {
            const auto version = path.stem().string();
            const auto sql = readFile(path);
            const auto sum = checksum(sql);

            pqxx::work tx(*conn);
            const auto existing = tx.exec("SELECT checksum FROM schema_migrations WHERE version = $1", pqxx::params{version});
            if (!existing.empty()) {
                if (existing[0][0].as<std::string>() != sum)
                    log::warn("migrator", version + " was modified after it was applied; add a new migration instead");
                tx.abort();
                continue;
            }
            log::info("migrator", "applying " + version);
            tx.exec(sql);
            tx.exec("INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)", pqxx::params{version, sum});
            tx.commit();
            done.push_back(version);
        }
    } catch (...) {
        pqxx::nontransaction(*conn).exec("SELECT pg_advisory_unlock(" + std::to_string(kAdvisoryLockKey) + ")");
        throw;
    }
    pqxx::nontransaction(*conn).exec("SELECT pg_advisory_unlock(" + std::to_string(kAdvisoryLockKey) + ")");
    log::info("migrator", done.empty() ? "schema is up to date" : "applied " + std::to_string(done.size()) + " migration(s)");
    return done;
}

std::vector<AppliedMigration> Migrator::applied()
{
    auto conn = pool_.acquire();
    pqxx::read_transaction tx(*conn);
    std::vector<AppliedMigration> out;
    for (const auto& row : tx.exec("SELECT version, to_char(applied_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') "
                                   "FROM schema_migrations ORDER BY version"))
        out.push_back({row[0].as<std::string>(), row[1].as<std::string>()});
    return out;
}

} // namespace dict
