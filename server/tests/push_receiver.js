// A stand-in push service for push_smoke.sh. It makes a browser-like subscription (P-256 key + auth secret), accepts
// POSTs like a real push service, decrypts them with the independent `http_ece` library and checks the VAPID token.
//   node push_receiver.js <port> <out.json>     prints the subscription keys as JSON, then serves
// Paths: /ok/* answer 201, /gone/* answer 410. Every request is appended to out.json as one line.
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const ece = require('http_ece');

const [port, out] = [Number(process.argv[2]), process.argv[3]];
const ua = crypto.createECDH('prime256v1');
ua.generateKeys();
const auth = crypto.randomBytes(16);
const b64u = (b) => Buffer.from(b).toString('base64url');
console.log(JSON.stringify({ p256dh: b64u(ua.getPublicKey()), auth: b64u(auth) }));

function checkVapid(header, audience) {
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(header || '');
  if (!m) return 'no vapid header';
  const [h, c, sig] = m[1].split('.');
  const claims = JSON.parse(Buffer.from(c, 'base64url'));
  const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256',
    x: b64u(Buffer.from(m[2], 'base64url').subarray(1, 33)), y: b64u(Buffer.from(m[2], 'base64url').subarray(33, 65)) }, format: 'jwk' });
  const ok = crypto.verify('sha256', Buffer.from(`${h}.${c}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'));
  if (!ok) return 'bad signature';
  if (claims.aud !== audience) return `aud ${claims.aud} != ${audience}`;
  if (!(claims.exp > Date.now() / 1000 && claims.exp <= Date.now() / 1000 + 24 * 3600)) return 'bad exp';
  if (!/^(mailto:|https:)/.test(claims.sub)) return 'bad sub';
  return 'ok';
}

http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const rec = { path: req.url, ttl: req.headers.ttl, encoding: req.headers['content-encoding'],
      vapid: checkVapid(req.headers.authorization, `http://127.0.0.1:${port}`) };
    try {
      rec.message = JSON.parse(ece.decrypt(Buffer.concat(chunks), { version: 'aes128gcm', privateKey: ua, authSecret: b64u(auth) }).toString());
    } catch (e) { rec.error = String(e.message || e); }
    fs.appendFileSync(out, JSON.stringify(rec) + '\n');
    res.writeHead(req.url.startsWith('/gone') ? 410 : 201).end();
  });
}).listen(port, '127.0.0.1');
