#pragma once

#include "core/Db.h"

#include <string>
#include <vector>

namespace dict {

struct AppliedMigration {
    std::string version;
    std::string appliedAt;
};

// Applies db/migrations/NNNN_*.sql in name order, each in its own transaction, recording them in schema_migrations.
// A session-level advisory lock keeps two server instances from migrating at the same time.
class Migrator {
public:
    Migrator(DbPool& pool, std::string dir) : pool_(pool), dir_(std::move(dir)) {}

    // Returns the versions applied by this call.
    std::vector<std::string> migrate();
    std::vector<AppliedMigration> applied();

private:
    DbPool& pool_;
    std::string dir_;
};

} // namespace dict
