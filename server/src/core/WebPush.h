#pragma once

#include <string>

// Web Push sender: VAPID (RFC 8292) for identifying this server, message encryption (RFC 8291, aes128gcm) and the
// HTTP request to the browser's push service (RFC 8030). Uses OpenSSL for P-256 and AES-GCM.
namespace dict::webpush {

struct Keys {
    std::string publicKey;  // raw uncompressed P-256 point, 65 bytes
    std::string privateKey; // raw scalar, 32 bytes
};

// A browser's subscription as PushSubscription.toJSON() gives it (keys in base64url).
struct Subscription {
    std::string endpoint;
    std::string p256dh;
    std::string auth;
};

struct Result {
    long status = 0;   // HTTP status from the push service; 0: no answer (network, TLS, timeout)
    std::string body;
};

Keys generateKeys();

// Encrypted message body for one browser (salt and the sender's one-off key are random).
std::string encrypt(const std::string& uaPublic, const std::string& authSecret, const std::string& plaintext);

// "vapid t=<jwt>, k=<public key>" for the endpoint's origin, valid for 12 hours.
std::string vapidAuthorization(const Keys& keys, const std::string& endpoint, const std::string& subject);

// Encrypts and sends. `allowHttp` admits http:// endpoints (only for local tests).
Result send(const Keys& keys, const std::string& subject, const Subscription& sub, const std::string& payload,
            bool allowHttp = false, long ttlSec = 24 * 3600);

// The scheme://host[:port] part of a URL ("" when it is not http(s)).
std::string origin(const std::string& url);

} // namespace dict::webpush
