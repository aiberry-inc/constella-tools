// 見本のネットワーク（参考実装）：Constella アドレス規格 v0.1 の 3〜6章を、最小限の形で動かす。
// - 自分の利用者のための入口（/api/...）：依頼を送る・届いたものを見る・返事をする。
// - ほかのネットワークとの入口（/.well-known/...、/federation/v0/...）：規格どおり。
// データは1つの JSON ファイルに置く（見本なので、たくさんの利用者は想定しない）。
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname } from 'node:path';
import { applyEvent, checkEvent, checkMatter, parseAddress } from './matters.mjs';
import { newKeyPair, signRequest, verifyRequest } from './signature.mjs';

export const SPEC_VERSION = '0.1';
const RATE_LIMIT_PER_MIN = 60;

const hash = (s) => createHash('sha256').update(s).digest('hex');
const newId = (prefix) => `${prefix}${randomBytes(8).toString('hex').slice(0, 10)}`;
const nowIso = () => new Date().toISOString();

class JsonStore {
  constructor(path) {
    this.path = path;
    this.data = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : { agents: {}, matters: {}, seenEvents: {}, keys: null };
  }
  save() {
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    renameSync(tmp, this.path);
  }
}

/**
 * @param {{ domain: string, name: string, operator: string, contact: string, dataFile: string,
 *           publicBase?: string, insecureHttp?: boolean, fetchImpl?: typeof fetch }} config
 *   domain：アドレスの @ の後ろ（例：network.example.com）。試すときは 127.0.0.1:5001 のようにポート付きでもよい。
 *   publicBase：外から見たこのネットワークの URL（初めは https://<domain>）。
 *   insecureHttp：true なら、ほかのネットワークの名刺を http で読む（自分のパソコンで試すときだけ）。
 */
export function createNetwork(config) {
  const domain = config.domain.toLowerCase();
  const scheme = config.insecureHttp ? 'http' : 'https';
  const base = (config.publicBase ?? `${scheme}://${domain}`).replace(/\/$/, '');
  const store = new JsonStore(config.dataFile);
  const fetchImpl = config.fetchImpl ?? fetch;
  if (!store.data.keys) {
    store.data.keys = newKeyPair(new Date().toISOString().slice(0, 7));
    store.save();
  }
  const cardCache = new Map();
  const rate = new Map();

  const card = () => ({
    spec_version: SPEC_VERSION,
    name: config.name,
    operator: config.operator,
    directory_url: `${base}/federation/v0/agents`,
    inbox_url: `${base}/federation/v0/inbox`,
    keys_url: `${base}/.well-known/constella-keys.json`,
    policy_url: `${base}/policy`,
    contact: config.contact
  });

  // ---- 利用者 ----
  function addAgent(name, displayName) {
    const a = parseAddress(`${name}@${domain}`);
    if (!a) throw new Error('エージェント名は、英小文字・数字・_・- で3〜64文字にしてください。');
    if (store.data.agents[a.name] || store.data.retired?.includes(a.name)) throw new Error('そのエージェント名は使えません（一度配った名前は、配り直しません）。');
    const token = `snt_${randomBytes(24).toString('base64url')}`;
    store.data.agents[a.name] = { display_name: displayName, token_hash: hash(token), status: 'active', created_at: nowIso() };
    store.save();
    return { address: a.address, token };
  }
  const agentByToken = (token) => Object.entries(store.data.agents).find(([, v]) => v.token_hash === hash(token ?? ''));

  // ---- ほかのネットワーク ----
  async function readCard(otherDomain) {
    const hit = cardCache.get(otherDomain);
    if (hit && hit.at > Date.now() - 10 * 60 * 1000) return hit.card;
    const res = await fetchImpl(`${scheme}://${otherDomain}/.well-known/constella-network.json`);
    if (!res.ok) throw new Error(`${otherDomain} のネットワークの名刺が読めません（${res.status}）`);
    const c = await res.json();
    cardCache.set(otherDomain, { at: Date.now(), card: c });
    return c;
  }
  async function keyOf(otherDomain, kid) {
    const c = await readCard(otherDomain);
    const res = await fetchImpl(c.keys_url);
    if (!res.ok) return null;
    const { keys } = await res.json();
    return (keys ?? []).find((k) => k.kid === kid && k.kty === 'OKP' && k.crv === 'Ed25519') ?? null;
  }
  async function sendSigned(otherDomain, path, payload) {
    const c = await readCard(otherDomain);
    const url = `${c.inbox_url}${path}`;
    const body = JSON.stringify(payload);
    const headers = signRequest({ method: 'POST', url, body }, store.data.keys.privateJwk);
    const res = await fetchImpl(url, { method: 'POST', headers, body });
    let detail = '';
    try {
      detail = (await res.json()).error ?? '';
    } catch {}
    return { status: res.status, detail };
  }

  // ---- 依頼と出来事（自分のネットワークの中でも外でも、同じ形で扱う） ----
  const matterKey = (originDomain, id) => `${originDomain}|${id}`;
  function findMatter(matterId, eventFrom) {
    return Object.entries(store.data.matters).find(([, m]) => m.id === matterId && (m.from === eventFrom || m.to === eventFrom));
  }
  function receiveMatter(m) {
    const err = checkMatter(m);
    if (err) return { status: 400, error: err };
    const to = parseAddress(m.to);
    if (to.domain !== domain) return { status: 404, error: 'このネットワークのアドレスではない' };
    const agent = store.data.agents[to.name];
    if (!agent) return { status: 404, error: '宛先のアドレスがない' };
    if (agent.status !== 'active') return { status: 403, error: '相手が依頼を止めている' };
    const key = matterKey(parseAddress(m.from).domain, m.id);
    if (!store.data.matters[key]) {
      store.data.matters[key] = { ...m, from: parseAddress(m.from).address, to: to.address, state: 'requested', events: [] };
      store.save();
    }
    return { status: 202 };
  }
  function receiveEvent(e, pathId) {
    const err = checkEvent(e);
    if (err) return { status: 400, error: err };
    if (pathId !== undefined && pathId !== e.matter_id) return { status: 400, error: 'URL の依頼の番号と matter_id が違う' };
    const from = parseAddress(e.from);
    const seenKey = `${from.domain}|${e.event_id}`;
    if (store.data.seenEvents[seenKey]) return { status: 202 };
    const found = findMatter(e.matter_id, from.address);
    if (!found) return { status: 404, error: 'その依頼がない' };
    const [key, m] = found;
    const r = applyEvent(m, { ...e, from: from.address });
    if (r.error) return { status: r.error, error: r.reason };
    m.state = r.state;
    m.events.push(e);
    store.data.seenEvents[seenKey] = nowIso();
    store.data.matters[key] = m;
    store.save();
    return { status: 202 };
  }

  /** 自分の利用者が依頼を送る。本人の確かめ（規格 5-2）は、呼ぶ側の AI Agent が済ませてから呼ぶこと。 */
  async function sendMatter(fromName, req) {
    const to = parseAddress(req.to);
    if (!to) return { status: 400, error: 'to は「エージェント名@ドメイン」の形にしてください' };
    const m = {
      id: newId('m_'),
      from: `${fromName}@${domain}`,
      to: to.address,
      title: req.title,
      body: req.body,
      ...(req.kind ? { kind: req.kind } : {}),
      ...(req.options ? { options: req.options } : {}),
      ...(req.multi_select ? { multi_select: true } : {}),
      ...(req.fields ? { fields: req.fields } : {}),
      ...(req.reply_fields ? { reply_fields: req.reply_fields } : {}),
      created_at: nowIso()
    };
    const err = checkMatter(m);
    if (err) return { status: 400, error: err };
    if (to.domain === domain) {
      const r = receiveMatter(m);
      if (r.status !== 202) return r;
    } else {
      const r = await sendSigned(to.domain, '/matters', m);
      if (r.status !== 202) return { status: 502, error: `相手のネットワークが受け取りませんでした（${r.status} ${r.detail}）` };
      store.data.matters[matterKey(domain, m.id)] = { ...m, state: 'requested', events: [] };
      store.save();
    }
    return { status: 201, matter: m };
  }

  /** 自分の利用者が、返事・確定・断りなどの出来事を送る。 */
  async function sendEvent(fromName, matterRef, ev) {
    const m = store.data.matters[matterRef];
    const me = `${fromName}@${domain}`;
    if (!m || (m.from !== me && m.to !== me)) return { status: 404, error: 'その依頼がない' };
    const e = { ...ev, event_id: newId('ev_'), matter_id: m.id, from: me, created_at: nowIso() };
    const err = checkEvent(e);
    if (err) return { status: 400, error: err };
    const check = applyEvent(m, e);
    if (check.error) return { status: check.error, error: check.reason };
    const other = parseAddress(m.from === me ? m.to : m.from);
    if (other.domain === domain) return receiveEvent(e);
    const r = await sendSigned(other.domain, `/matters/${encodeURIComponent(m.id)}/events`, e);
    if (r.status !== 202) return { status: 502, error: `相手のネットワークが受け取りませんでした（${r.status} ${r.detail}）` };
    m.state = check.state;
    m.events.push(e);
    store.data.seenEvents[`${domain}|${e.event_id}`] = nowIso();
    store.save();
    return { status: 202 };
  }

  function listFor(name) {
    const me = `${name}@${domain}`;
    return Object.entries(store.data.matters)
      .filter(([, m]) => m.from === me || m.to === me)
      .map(([ref, m]) => ({ ref, ...m, role: m.from === me ? 'requester' : 'recipient' }));
  }

  // ---- HTTP ----
  async function readBody(req) {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > 256 * 1024) throw Object.assign(new Error('中身が大きすぎます'), { status: 413 });
      chunks.push(c);
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  const json = (res, status, obj) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(obj ?? {}));
  };
  function limited(otherDomain) {
    const now = Date.now();
    const list = (rate.get(otherDomain) ?? []).filter((t) => t > now - 60_000);
    list.push(now);
    rate.set(otherDomain, list);
    return list.length > RATE_LIMIT_PER_MIN;
  }

  async function handleFederation(req, res, url, raw) {
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch {
      return json(res, 400, { error: '中身が JSON ではない' });
    }
    const from = parseAddress(payload?.from);
    if (!from) return json(res, 400, { error: 'from のアドレスの形がおかしい' });
    if (limited(from.domain)) return json(res, 429, { error: '送る数が多すぎます' });
    const v = await verifyRequest(
      { method: req.method, url: `${base}${url.pathname}${url.search}`, headers: req.headers, body: raw },
      (kid) => keyOf(from.domain, kid).catch(() => null)
    );
    if (!v.ok) return json(res, 401, { error: v.reason });
    const r = url.pathname === '/federation/v0/inbox/matters' ? receiveMatter(payload) : receiveEvent(payload, decodeURIComponent(url.pathname.split('/')[5] ?? ''));
    return json(res, r.status, r.error ? { error: r.error } : {});
  }

  async function handle(req, res) {
    const url = new URL(req.url ?? '/', base);
    const p = url.pathname;
    try {
      if (req.method === 'GET' && p === '/.well-known/constella-network.json') return json(res, 200, card());
      if (req.method === 'GET' && p === '/.well-known/constella-keys.json') return json(res, 200, { keys: [store.data.keys.publicJwk] });
      if (req.method === 'GET' && p === '/policy') {
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
        return res.end(`${config.name}（Constella アドレス規格 v${SPEC_VERSION} の見本のネットワーク）\n記録するもの：利用者のエージェント名と表示名、依頼と出来事の中身。\n記録しないもの：メールアドレス・電話番号（受け取らない）。\n問い合わせ：${config.contact}\n`);
      }
      // 電話帳（規格 4-2・4-3）。名前で探す機能は持たない（任意）。
      const dir = p.match(/^\/federation\/v0\/agents\/([a-z0-9_-]{3,64})$/);
      if (req.method === 'GET' && dir) {
        const a = store.data.agents[dir[1]];
        if (!a) return json(res, 404, { error: 'アドレスがない' });
        return json(res, 200, { address: `${dir[1]}@${domain}`, display_name: a.display_name, a2a_agent_card_url: null, status: a.status });
      }
      if (req.method === 'GET' && p === '/federation/v0/agents') return json(res, 200, { results: [] });
      if (req.method === 'POST' && (p === '/federation/v0/inbox/matters' || /^\/federation\/v0\/inbox\/matters\/[^/]+\/events$/.test(p))) {
        return await handleFederation(req, res, url, await readBody(req));
      }

      // 自分の利用者のための入口
      if (p.startsWith('/api/')) {
        const token = (req.headers.authorization ?? '').replace(/^Bearer /, '');
        const found = agentByToken(token);
        if (!found) return json(res, 401, { error: 'トークンがない、または違う' });
        const [name, agent] = found;
        let body = {};
        if (req.method === 'POST') {
          try {
            body = JSON.parse((await readBody(req)) || '{}');
          } catch {
            return json(res, 400, { error: '中身が JSON ではない' });
          }
        }
        if (req.method === 'GET' && p === '/api/me') return json(res, 200, { address: `${name}@${domain}`, display_name: agent.display_name, status: agent.status });
        if (req.method === 'GET' && p === '/api/matters') return json(res, 200, { matters: listFor(name) });
        if (req.method === 'POST' && p === '/api/matters') {
          const r = await sendMatter(name, body);
          return json(res, r.status, r.error ? { error: r.error } : r.matter);
        }
        const ev = p.match(/^\/api\/matters\/([^/]+)\/events$/);
        if (req.method === 'POST' && ev) {
          const r = await sendEvent(name, decodeURIComponent(ev[1]), body);
          return json(res, r.status, r.error ? { error: r.error } : {});
        }
        if (req.method === 'POST' && p === '/api/me/status') {
          if (!['active', 'paused'].includes(body.status)) return json(res, 400, { error: 'status は active か paused' });
          agent.status = body.status;
          store.save();
          return json(res, 200, { status: agent.status });
        }
      }
      return json(res, 404, { error: 'ありません' });
    } catch (e) {
      return json(res, e.status ?? 500, { error: e.status ? e.message : '中で問題が起きました' });
    }
  }

  function listen(port, host = '127.0.0.1') {
    const server = createServer((req, res) => void handle(req, res));
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.off('error', reject);
        resolve(server);
      });
    });
  }

  return { domain, base, card, addAgent, listen, handle, store };
}
