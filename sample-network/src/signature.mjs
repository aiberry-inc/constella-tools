// ネットワークどうしの署名（規格 6-3）。
// HTTP メッセージ署名（RFC 9421）の、この規格で使う最小限の形だけを作る。
// - 署名に含める部分：@method・@target-uri・content-digest（RFC 9530）・content-type
// - 鍵：Ed25519。公開鍵は JWK Set（RFC 7517。Ed25519 の書き方は RFC 8037）で公開する。
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';

const COMPONENTS = ['@method', '@target-uri', 'content-digest', 'content-type'];
export const MAX_AGE_SEC = 5 * 60;

export function newKeyPair(kid) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return { kid, privateJwk: { ...privateKey.export({ format: 'jwk' }), kid }, publicJwk: { ...publicKey.export({ format: 'jwk' }), kid } };
}

export function contentDigest(body) {
  return `sha-256=:${createHash('sha256').update(body).digest('base64')}:`;
}

function signatureBase({ method, url, digest, contentType }, params) {
  const values = { '@method': method.toUpperCase(), '@target-uri': url, 'content-digest': digest, 'content-type': contentType };
  const lines = COMPONENTS.map((c) => `"${c}": ${values[c]}`);
  lines.push(`"@signature-params": ${params}`);
  return lines.join('\n');
}

function paramsString(created, kid) {
  return `(${COMPONENTS.map((c) => `"${c}"`).join(' ')});created=${created};keyid="${kid}";alg="ed25519"`;
}

/** 送るときに付けるヘッダーを作る。 */
export function signRequest({ method, url, body, contentType = 'application/json' }, privateJwk, now = Date.now()) {
  const digest = contentDigest(body);
  const created = Math.floor(now / 1000);
  const params = paramsString(created, privateJwk.kid);
  const base = signatureBase({ method, url, digest, contentType }, params);
  const sig = sign(null, Buffer.from(base), createPrivateKey({ key: privateJwk, format: 'jwk' })).toString('base64');
  return {
    'content-type': contentType,
    'content-digest': digest,
    'signature-input': `sig1=${params}`,
    signature: `sig1=:${sig}:`
  };
}

/**
 * 受け取ったときに確かめる。keysFor(keyid) は、送り手のネットワークの公開鍵の一覧から、その鍵を返す。
 * @returns {Promise<{ ok: true } | { ok: false, reason: string }>}
 */
export async function verifyRequest({ method, url, headers, body }, keyFor, now = Date.now()) {
  const input = headers['signature-input'];
  const signature = headers['signature'];
  const digest = headers['content-digest'];
  const contentType = headers['content-type'] ?? '';
  if (!input || !signature || !digest) return { ok: false, reason: '署名がありません' };
  if (digest !== contentDigest(body)) return { ok: false, reason: '中身の要約値が合いません' };
  const m = input.match(/^sig1=(\(([^)]*)\);created=(\d+);keyid="([^"]+)";alg="ed25519")$/);
  if (!m) return { ok: false, reason: '署名の情報の形がおかしい' };
  const [, params, comps, created, kid] = m;
  if (comps !== COMPONENTS.map((c) => `"${c}"`).join(' ')) return { ok: false, reason: '署名に含める部分が足りません' };
  const age = Math.floor(now / 1000) - Number(created);
  if (age > MAX_AGE_SEC || age < -60) return { ok: false, reason: '署名の時刻が古すぎるか、未来です' };
  const s = signature.match(/^sig1=:([A-Za-z0-9+/=]+):$/);
  if (!s) return { ok: false, reason: '署名の形がおかしい' };
  const jwk = await keyFor(kid);
  if (!jwk) return { ok: false, reason: '鍵が見つかりません' };
  const base = signatureBase({ method, url, digest, contentType }, params);
  const ok = verify(null, Buffer.from(base), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(s[1], 'base64'));
  return ok ? { ok: true } : { ok: false, reason: '署名が合いません' };
}
