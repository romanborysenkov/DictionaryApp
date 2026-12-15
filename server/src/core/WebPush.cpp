#include "core/WebPush.h"

#include "core/Crypto.h"

#include <curl/curl.h>
#include <openssl/bn.h>
#include <openssl/core_names.h>
#include <openssl/ec.h>
#include <openssl/evp.h>
#include <openssl/param_build.h>
#include <openssl/rand.h>

#include <chrono>
#include <memory>
#include <mutex>
#include <stdexcept>

namespace dict::webpush {

namespace {

// RAII for OpenSSL objects.
struct PkeyFree { void operator()(EVP_PKEY* p) const { EVP_PKEY_free(p); } };
struct CtxFree { void operator()(EVP_PKEY_CTX* p) const { EVP_PKEY_CTX_free(p); } };
struct MdCtxFree { void operator()(EVP_MD_CTX* p) const { EVP_MD_CTX_free(p); } };
struct CipherFree { void operator()(EVP_CIPHER_CTX* p) const { EVP_CIPHER_CTX_free(p); } };
struct BnFree { void operator()(BIGNUM* p) const { BN_free(p); } };
struct BldFree { void operator()(OSSL_PARAM_BLD* p) const { OSSL_PARAM_BLD_free(p); } };
struct ParamFree { void operator()(OSSL_PARAM* p) const { OSSL_PARAM_free(p); } };
struct SigFree { void operator()(ECDSA_SIG* p) const { ECDSA_SIG_free(p); } };
using Pkey = std::unique_ptr<EVP_PKEY, PkeyFree>;

void check(bool ok, const char* what)
{
    if (!ok)
        throw std::runtime_error(std::string("webpush: ") + what);
}

std::string randomBytes(std::size_t n)
{
    std::string out(n, '\0');
    check(RAND_bytes(reinterpret_cast<unsigned char*>(out.data()), static_cast<int>(n)) == 1, "random");
    return out;
}

std::string rawPublic(EVP_PKEY* key)
{
    unsigned char buf[65];
    std::size_t len = 0;
    check(EVP_PKEY_get_octet_string_param(key, OSSL_PKEY_PARAM_PUB_KEY, buf, sizeof buf, &len) == 1 && len == 65, "public key");
    return {reinterpret_cast<char*>(buf), len};
}

// A P-256 key from raw parts: the public point alone, or with the private scalar.
Pkey makeKey(const std::string& pub, const std::string* priv)
{
    std::unique_ptr<OSSL_PARAM_BLD, BldFree> bld(OSSL_PARAM_BLD_new());
    check(bld != nullptr, "params");
    std::unique_ptr<BIGNUM, BnFree> d;
    check(OSSL_PARAM_BLD_push_utf8_string(bld.get(), OSSL_PKEY_PARAM_GROUP_NAME, "prime256v1", 0) == 1, "group");
    check(OSSL_PARAM_BLD_push_octet_string(bld.get(), OSSL_PKEY_PARAM_PUB_KEY, pub.data(), pub.size()) == 1, "pub");
    if (priv) {
        d.reset(BN_bin2bn(reinterpret_cast<const unsigned char*>(priv->data()), static_cast<int>(priv->size()), nullptr));
        check(d && OSSL_PARAM_BLD_push_BN(bld.get(), OSSL_PKEY_PARAM_PRIV_KEY, d.get()) == 1, "priv");
    }
    std::unique_ptr<OSSL_PARAM, ParamFree> params(OSSL_PARAM_BLD_to_param(bld.get()));
    std::unique_ptr<EVP_PKEY_CTX, CtxFree> ctx(EVP_PKEY_CTX_new_from_name(nullptr, "EC", nullptr));
    check(params && ctx && EVP_PKEY_fromdata_init(ctx.get()) == 1, "key ctx");
    EVP_PKEY* key = nullptr;
    check(EVP_PKEY_fromdata(ctx.get(), &key, priv ? EVP_PKEY_KEYPAIR : EVP_PKEY_PUBLIC_KEY, params.get()) == 1, "bad P-256 key");
    return Pkey(key);
}

std::string ecdh(EVP_PKEY* mine, EVP_PKEY* peer)
{
    std::unique_ptr<EVP_PKEY_CTX, CtxFree> ctx(EVP_PKEY_CTX_new(mine, nullptr));
    std::size_t len = 0;
    check(ctx && EVP_PKEY_derive_init(ctx.get()) == 1 && EVP_PKEY_derive_set_peer(ctx.get(), peer) == 1
              && EVP_PKEY_derive(ctx.get(), nullptr, &len) == 1, "ecdh");
    std::string out(len, '\0');
    check(EVP_PKEY_derive(ctx.get(), reinterpret_cast<unsigned char*>(out.data()), &len) == 1, "ecdh");
    out.resize(len);
    return out;
}

// HKDF-SHA256 with output up to 32 bytes: extract, then one expand round.
std::string hkdf(const std::string& salt, const std::string& ikm, const std::string& info, std::size_t len)
{
    const auto prk = crypto::hmacSha256(salt, ikm);
    return crypto::hmacSha256(prk, info + '\x01').substr(0, len);
}

std::string aes128gcm(const std::string& key, const std::string& nonce, const std::string& plain)
{
    std::unique_ptr<EVP_CIPHER_CTX, CipherFree> ctx(EVP_CIPHER_CTX_new());
    std::string out(plain.size() + 16, '\0');
    int len = 0, tail = 0;
    auto* o = reinterpret_cast<unsigned char*>(out.data());
    check(ctx && EVP_EncryptInit_ex(ctx.get(), EVP_aes_128_gcm(), nullptr, nullptr, nullptr) == 1
              && EVP_CIPHER_CTX_ctrl(ctx.get(), EVP_CTRL_GCM_SET_IVLEN, static_cast<int>(nonce.size()), nullptr) == 1
              && EVP_EncryptInit_ex(ctx.get(), nullptr, nullptr, reinterpret_cast<const unsigned char*>(key.data()),
                                    reinterpret_cast<const unsigned char*>(nonce.data())) == 1
              && EVP_EncryptUpdate(ctx.get(), o, &len, reinterpret_cast<const unsigned char*>(plain.data()), static_cast<int>(plain.size())) == 1
              && EVP_EncryptFinal_ex(ctx.get(), o + len, &tail) == 1
              && EVP_CIPHER_CTX_ctrl(ctx.get(), EVP_CTRL_GCM_GET_TAG, 16, o + len + tail) == 1, "aes-gcm");
    out.resize(static_cast<std::size_t>(len + tail) + 16);
    return out;
}

// ES256 signature as JWS wants it: r || s, 32 bytes each.
std::string signEs256(const Keys& keys, const std::string& data)
{
    auto key = makeKey(keys.publicKey, &keys.privateKey);
    std::unique_ptr<EVP_MD_CTX, MdCtxFree> md(EVP_MD_CTX_new());
    std::size_t len = 0;
    check(md && EVP_DigestSignInit(md.get(), nullptr, EVP_sha256(), nullptr, key.get()) == 1
              && EVP_DigestSign(md.get(), nullptr, &len, reinterpret_cast<const unsigned char*>(data.data()), data.size()) == 1, "sign");
    std::string der(len, '\0');
    check(EVP_DigestSign(md.get(), reinterpret_cast<unsigned char*>(der.data()), &len,
                         reinterpret_cast<const unsigned char*>(data.data()), data.size()) == 1, "sign");
    const auto* p = reinterpret_cast<const unsigned char*>(der.data());
    std::unique_ptr<ECDSA_SIG, SigFree> sig(d2i_ECDSA_SIG(nullptr, &p, static_cast<long>(len)));
    check(sig != nullptr, "signature");
    std::string out(64, '\0');
    auto* o = reinterpret_cast<unsigned char*>(out.data());
    check(BN_bn2binpad(ECDSA_SIG_get0_r(sig.get()), o, 32) == 32 && BN_bn2binpad(ECDSA_SIG_get0_s(sig.get()), o + 32, 32) == 32, "signature");
    return out;
}

std::once_flag curlInit;

size_t collect(char* data, size_t size, size_t count, void* out)
{
    auto* s = static_cast<std::string*>(out);
    if (s->size() < 4096)
        s->append(data, size * count);
    return size * count;
}

} // namespace

Keys generateKeys()
{
    Pkey key(EVP_PKEY_Q_keygen(nullptr, nullptr, "EC", "P-256"));
    check(key != nullptr, "keygen");
    BIGNUM* d = nullptr;
    check(EVP_PKEY_get_bn_param(key.get(), OSSL_PKEY_PARAM_PRIV_KEY, &d) == 1, "private key");
    std::unique_ptr<BIGNUM, BnFree> dd(d);
    std::string priv(32, '\0');
    check(BN_bn2binpad(d, reinterpret_cast<unsigned char*>(priv.data()), 32) == 32, "private key");
    return {rawPublic(key.get()), priv};
}

std::string encrypt(const std::string& uaPublic, const std::string& authSecret, const std::string& plaintext)
{
    check(uaPublic.size() == 65 && uaPublic[0] == '\x04', "browser key must be an uncompressed P-256 point");
    check(authSecret.size() == 16, "auth secret must be 16 bytes");
    auto peer = makeKey(uaPublic, nullptr);
    Pkey local(EVP_PKEY_Q_keygen(nullptr, nullptr, "EC", "P-256"));
    check(local != nullptr, "keygen");
    const auto asPublic = rawPublic(local.get());
    const auto shared = ecdh(local.get(), peer.get());

    // RFC 8291 §3.4: mix in the auth secret and both public keys, then derive the content key and nonce.
    const auto ikm = hkdf(authSecret, shared, std::string("WebPush: info") + '\0' + uaPublic + asPublic, 32);
    const auto salt = randomBytes(16);
    const auto cek = hkdf(salt, ikm, std::string("Content-Encoding: aes128gcm") + '\0', 16);
    const auto nonce = hkdf(salt, ikm, std::string("Content-Encoding: nonce") + '\0', 12);

    // One record: the message and the 0x02 "last record" delimiter. Header: salt, record size, key id = our key.
    const auto cipher = aes128gcm(cek, nonce, plaintext + '\x02');
    std::string out = salt;
    const std::uint32_t rs = 4096;
    out += static_cast<char>(rs >> 24); out += static_cast<char>(rs >> 16); out += static_cast<char>(rs >> 8); out += static_cast<char>(rs);
    out += static_cast<char>(asPublic.size());
    out += asPublic;
    out += cipher;
    return out;
}

std::string origin(const std::string& url)
{
    const auto scheme = url.find("://");
    if (scheme == std::string::npos)
        return "";
    const auto s = url.substr(0, scheme);
    if (s != "https" && s != "http")
        return "";
    const auto end = url.find('/', scheme + 3);
    return url.substr(0, end);
}

std::string vapidAuthorization(const Keys& keys, const std::string& endpoint, const std::string& subject)
{
    const auto exp = std::chrono::duration_cast<std::chrono::seconds>(std::chrono::system_clock::now().time_since_epoch()).count() + 12 * 3600;
    auto quote = [](const std::string& v) {
        std::string out = "\"";
        for (char c : v) {
            if (c == '"' || c == '\\') out += '\\';
            if (static_cast<unsigned char>(c) >= 0x20) out += c;
        }
        return out + '"';
    };
    const auto header = crypto::base64UrlEncode(R"({"typ":"JWT","alg":"ES256"})");
    const auto claims = crypto::base64UrlEncode("{\"aud\":" + quote(origin(endpoint)) + ",\"exp\":" + std::to_string(exp)
                                                + ",\"sub\":" + quote(subject) + "}");
    const auto unsigned_ = header + "." + claims;
    const auto jwt = unsigned_ + "." + crypto::base64UrlEncode(signEs256(keys, unsigned_));
    return "vapid t=" + jwt + ", k=" + crypto::base64UrlEncode(keys.publicKey);
}

Result send(const Keys& keys, const std::string& subject, const Subscription& sub, const std::string& payload, bool allowHttp, long ttlSec)
{
    std::string p256dh, auth;
    if (!crypto::base64UrlDecode(sub.p256dh, p256dh) || !crypto::base64UrlDecode(sub.auth, auth))
        throw std::runtime_error("webpush: subscription keys are not base64url");
    const auto bodyBytes = encrypt(p256dh, auth, payload);
    const auto authorization = vapidAuthorization(keys, sub.endpoint, subject);

    std::call_once(curlInit, [] { curl_global_init(CURL_GLOBAL_DEFAULT); });
    Result r;
    CURL* curl = curl_easy_init();
    if (!curl)
        return r;
    curl_slist* headers = nullptr;
    headers = curl_slist_append(headers, "Content-Type: application/octet-stream");
    headers = curl_slist_append(headers, "Content-Encoding: aes128gcm");
    headers = curl_slist_append(headers, ("TTL: " + std::to_string(ttlSec)).c_str());
    headers = curl_slist_append(headers, "Urgency: normal");
    headers = curl_slist_append(headers, ("Authorization: " + authorization).c_str());
    curl_easy_setopt(curl, CURLOPT_URL, sub.endpoint.c_str());
    curl_easy_setopt(curl, CURLOPT_HTTPHEADER, headers);
    curl_easy_setopt(curl, CURLOPT_POST, 1L);
    curl_easy_setopt(curl, CURLOPT_POSTFIELDS, bodyBytes.data());
    curl_easy_setopt(curl, CURLOPT_POSTFIELDSIZE, static_cast<long>(bodyBytes.size()));
    curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, collect);
    curl_easy_setopt(curl, CURLOPT_WRITEDATA, &r.body);
    curl_easy_setopt(curl, CURLOPT_TIMEOUT, 15L);
    curl_easy_setopt(curl, CURLOPT_NOSIGNAL, 1L);
    curl_easy_setopt(curl, CURLOPT_PROTOCOLS_STR, allowHttp ? "http,https" : "https");
    curl_easy_setopt(curl, CURLOPT_USERAGENT, "Dictionary-Server/1.0");
    if (curl_easy_perform(curl) == CURLE_OK)
        curl_easy_getinfo(curl, CURLINFO_RESPONSE_CODE, &r.status);
    curl_slist_free_all(headers);
    curl_easy_cleanup(curl);
    return r;
}

} // namespace dict::webpush
