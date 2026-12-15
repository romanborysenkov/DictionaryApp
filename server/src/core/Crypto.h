#pragma once

#include <string>
#include <string_view>

// Thin wrappers over libsodium: password hashing (argon2id), random tokens, SHA-256, HMAC-SHA256, base64url.
namespace dict::crypto {

void init(); // call once at startup

std::string hashPassword(std::string_view password);                       // argon2id, self-describing string
bool verifyPassword(std::string_view hash, std::string_view password);

std::string randomToken(std::size_t bytes = 32);                           // base64url, no padding
std::string sha256Hex(std::string_view data);
std::string hmacSha256(std::string_view key, std::string_view data);       // raw 32 bytes
bool constantTimeEquals(std::string_view a, std::string_view b);

std::string base64UrlEncode(std::string_view raw);
bool base64UrlDecode(std::string_view encoded, std::string& out);

} // namespace dict::crypto
