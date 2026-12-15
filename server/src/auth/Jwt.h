#pragma once

#include <optional>
#include <string>

namespace dict::auth {

struct AccessClaims {
    std::string userId;
    std::string sessionId;
    long long expiresAt = 0; // unix seconds
};

// Compact HS256 JWT for short-lived access tokens. The refresh token is an opaque random string stored hashed in `sessions`.
std::string signAccessToken(const AccessClaims& claims, const std::string& secret);
std::optional<AccessClaims> verifyAccessToken(const std::string& token, const std::string& secret, long long nowUnix);

} // namespace dict::auth
