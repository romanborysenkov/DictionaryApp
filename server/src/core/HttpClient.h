#pragma once

#include <cstddef>
#include <string>

namespace dict::http_client {

struct Response {
    long status = 0;  // 0: the request did not complete (network, TLS, timeout)
    std::string body;
};

// A blocking HTTPS GET with a short timeout (used for Google token checks).
Response get(const std::string& url, long timeoutSec = 10);

// A bigger download (an iCal calendar): follows up to 3 HTTPS redirects and stops at `maxBytes` (status 0 then).
Response fetch(const std::string& url, long timeoutSec = 20, std::size_t maxBytes = 20 * 1024 * 1024);

// Percent-encodes a query parameter value.
std::string urlEncode(const std::string& value);

} // namespace dict::http_client
