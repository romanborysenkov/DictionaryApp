#pragma once

// Entries and practice answers: parsing and writing, shared by the REST routes and sync.

#include <crow.h>
#include <pqxx/pqxx>

#include <optional>
#include <set>
#include <string>
#include <vector>

namespace dict::http {

extern const std::string kEntryJson; // one entry as JSON in SQL; expects the entry as `e`
extern const std::string kCardJson;  // one card as JSON in SQL; expects the card as `c`
extern const std::set<std::string> kKinds;

struct EntryInput {
    std::string id; // empty: the server makes one
    std::string kind = "word";
    std::string textEn;
    std::vector<std::string> translations;
    std::string transcription, partOfSpeech, notes;
    std::string examplesJson = "[]";
    std::optional<std::string> level, imageId;
    std::vector<std::string> tags;
};

EntryInput parseEntry(const crow::json::rvalue& b);
void requireOwnImage(pqxx::work& tx, const std::string& userId, const std::optional<std::string>& imageId);
void setTags(pqxx::work& tx, const std::string& userId, const std::string& entryId, const std::vector<std::string>& tags);
void requireUniqueText(pqxx::work& tx, const std::string& userId, const std::string& textEn, const std::string& exceptId);
std::string insertEntry(pqxx::work& tx, const std::string& userId, const EntryInput& in); // idempotent on a known client id
void updateEntry(pqxx::work& tx, const std::string& userId, const std::string& id, const EntryInput& in);
std::string entryJson(pqxx::work& tx, const std::string& userId, const std::string& id);
std::string requireEntryId(const std::string& id);

struct Review {
    std::string id, entryId, direction, mode, reviewedAt;
    int rating = 0;
    long long durationMs = 0;
    std::string state, due, lastReview;
    double stability = 0, difficulty = 0;
    long long reps = 0, lapses = 0;
};

enum class ReviewResult { Accepted, Duplicate, Skipped };
Review parseReview(const crow::json::rvalue& b);
ReviewResult applyReview(pqxx::work& tx, const std::string& userId, const Review& r);

// Serialises writes to one user's dictionary (exclusive) against sync reads (shared), so changes reach every device
// in the order of their sync numbers.
void lockUserData(pqxx::work& tx, const std::string& userId, bool exclusive);

} // namespace dict::http
