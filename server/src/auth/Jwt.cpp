#include "auth/Jwt.h"

#include "core/Crypto.h"

#include <crow/json.h>

namespace dict::auth {
namespace {
const std::string kHeader = crypto::base64UrlEncode(R"({"alg":"HS256","typ":"JWT"})");
}

std::string signAccessToken(const AccessClaims& c, const std::string& secret)
{
    crow::json::wvalue payload;
    payload["sub"] = c.userId;
    payload["sid"] = c.sessionId;
    payload["exp"] = c.expiresAt;
    const auto body = kHeader + "." + crypto::base64UrlEncode(payload.dump());
    return body + "." + crypto::base64UrlEncode(crypto::hmacSha256(secret, body));
}

std::optional<AccessClaims> verifyAccessToken(const std::string& token, const std::string& secret, long long nowUnix)
{
    const auto d1 = token.find('.');
    const auto d2 = token.rfind('.');
    if (d1 == std::string::npos || d2 == d1)
        return std::nullopt;
    const auto signingInput = token.substr(0, d2);
    if (token.substr(0, d1) != kHeader)
        return std::nullopt;

    std::string signature;
    if (!crypto::base64UrlDecode(token.substr(d2 + 1), signature) || !crypto::constantTimeEquals(signature, crypto::hmacSha256(secret, signingInput)))
        return std::nullopt;

    std::string json;
    if (!crypto::base64UrlDecode(token.substr(d1 + 1, d2 - d1 - 1), json))
        return std::nullopt;
    const auto p = crow::json::load(json);
    if (!p || !p.has("sub") || !p.has("sid") || !p.has("exp"))
        return std::nullopt;

    AccessClaims c{p["sub"].s(), p["sid"].s(), p["exp"].i()};
    if (c.expiresAt <= nowUnix)
        return std::nullopt;
    return c;
}

} // namespace dict::auth
