// 2つの見本のネットワークを立て、規格どおりに依頼と返事が行き来するかを確かめる。
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNetwork } from '../src/network.mjs';
import { signRequest, newKeyPair } from '../src/signature.mjs';

const dir = mkdtempSync(join(tmpdir(), 'snet-'));
let A, B, sa, sb, hanako, shop, taro;
const PA = 15301, PB = 15302;

async function api(net, token, method, path, body) {
  const res = await fetch(`${net.base}${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json() };
}
const mine = async (net, who) => (await api(net, who.token, 'GET', '/api/matters')).body.matters;

before(async () => {
  A = createNetwork({ domain: `127.0.0.1:${PA}`, name: 'ネットワークA', operator: 'A社', contact: 'a@example.com', dataFile: join(dir, 'a.json'), insecureHttp: true });
  B = createNetwork({ domain: `127.0.0.1:${PB}`, name: 'ネットワークB', operator: 'B社', contact: 'b@example.com', dataFile: join(dir, 'b.json'), insecureHttp: true });
  sa = await A.listen(PA);
  sb = await B.listen(PB);
  hanako = A.addAgent('hanako', '山田 花子');
  taro = A.addAgent('taro', '佐藤 太郎');
  shop = B.addAgent('ekimae', '駅前食堂');
});
after(() => {
  sa.close();
  sb.close();
});

test('名刺と鍵の一覧が、決まった場所にある（規格 4-1・6-3）', async () => {
  const c = await (await fetch(`${A.base}/.well-known/constella-network.json`)).json();
  assert.equal(c.spec_version, '0.1');
  for (const k of ['name', 'operator', 'directory_url', 'inbox_url', 'keys_url', 'policy_url', 'contact']) assert.ok(c[k], k);
  const keys = await (await fetch(c.keys_url)).json();
  assert.equal(keys.keys[0].kty, 'OKP');
  assert.equal(keys.keys[0].crv, 'Ed25519');
  assert.equal(keys.keys[0].d, undefined, '秘密の部分は出さない');
});

test('電話帳：アドレスから相手を確かめる。いなければ 404（規格 4-2）', async () => {
  const r = await (await fetch(`${B.base}/federation/v0/agents/ekimae`)).json();
  assert.equal(r.address, `ekimae@127.0.0.1:${PB}`);
  assert.equal(r.display_name, '駅前食堂');
  assert.equal(r.status, 'active');
  assert.equal((await fetch(`${B.base}/federation/v0/agents/nobody`)).status, 404);
});

test('ほかのネットワークへ依頼 → 返事 → 確定（規格 5・6章）', async () => {
  const sent = await api(A, hanako.token, 'POST', '/api/matters', { to: shop.address, title: '予約', body: '4人で予約したいです', options: ['金曜19時から2時間', '金曜19時半から2時間'] });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const atShop = (await mine(B, shop)).find((m) => m.id === sent.body.id);
  assert.equal(atShop.state, 'requested');
  assert.equal(atShop.from, hanako.address);
  const rep = await api(B, shop.token, 'POST', `/api/matters/${encodeURIComponent(atShop.ref)}/events`, { type: 'reply', choice: 2, text: 'ご予約を承りました。' });
  assert.equal(rep.status, 202, JSON.stringify(rep.body));
  const atHanako = (await mine(A, hanako)).find((m) => m.id === sent.body.id);
  assert.equal(atHanako.state, 'replied');
  assert.equal(atHanako.events.at(-1).choice, 2);
  const conf = await api(A, hanako.token, 'POST', `/api/matters/${encodeURIComponent(atHanako.ref)}/events`, { type: 'confirm' });
  assert.equal(conf.status, 202, JSON.stringify(conf.body));
  assert.equal((await mine(B, shop)).find((m) => m.id === sent.body.id).state, 'confirmed');
});

test('変更のお願いと新しい答えは、くり返せる。表にない出来事は 409（規格 5-5）', async () => {
  const sent = await api(A, hanako.token, 'POST', '/api/matters', { to: shop.address, title: '予約', body: '2人です', options: ['土曜18時から'] });
  const ref = (await mine(B, shop)).find((m) => m.id === sent.body.id).ref;
  const aref = (await mine(A, hanako)).find((m) => m.id === sent.body.id).ref;
  assert.equal((await api(A, hanako.token, 'POST', `/api/matters/${encodeURIComponent(aref)}/events`, { type: 'confirm' })).status, 409, '返事の前に確定はできない');
  await api(B, shop.token, 'POST', `/api/matters/${encodeURIComponent(ref)}/events`, { type: 'reply', choice: 1 });
  assert.equal((await api(A, hanako.token, 'POST', `/api/matters/${encodeURIComponent(aref)}/events`, { type: 'request_change', text: '日曜にできますか' })).status, 202);
  assert.equal((await api(B, shop.token, 'POST', `/api/matters/${encodeURIComponent(ref)}/events`, { type: 'reply', proposal: '日曜18時から', text: '日曜なら大丈夫です' })).status, 202);
  assert.equal((await mine(A, hanako)).find((m) => m.id === sent.body.id).state, 'replied');
  assert.equal((await api(B, shop.token, 'POST', `/api/matters/${encodeURIComponent(ref)}/events`, { type: 'confirm' })).status, 409, '確定できるのは依頼した側だけ');
});

test('断る（理由の種類付き）と、取り消し（規格 5-4）', async () => {
  const s1 = await api(A, hanako.token, 'POST', '/api/matters', { to: shop.address, title: '予約', body: '10人です', options: ['金曜19時から'] });
  const ref1 = (await mine(B, shop)).find((m) => m.id === s1.body.id).ref;
  assert.equal((await api(B, shop.token, 'POST', `/api/matters/${encodeURIComponent(ref1)}/events`, { type: 'decline', reason_kind: 'busy', reason: '満席です' })).status, 202);
  assert.equal((await mine(A, hanako)).find((m) => m.id === s1.body.id).state, 'declined');
  const s2 = await api(A, hanako.token, 'POST', '/api/matters', { to: shop.address, title: '予約', body: '3人です' });
  const aref2 = (await mine(A, hanako)).find((m) => m.id === s2.body.id).ref;
  assert.equal((await api(A, hanako.token, 'POST', `/api/matters/${encodeURIComponent(aref2)}/events`, { type: 'cancel' })).status, 202);
  assert.equal((await mine(B, shop)).find((m) => m.id === s2.body.id).state, 'cancelled');
});

test('同じネットワークの中でも、同じ形で届く', async () => {
  const s = await api(A, hanako.token, 'POST', '/api/matters', { to: taro.address, title: 'メッセージ', body: 'こんにちは' });
  assert.equal(s.status, 201);
  assert.equal((await mine(A, taro)).find((m) => m.id === s.body.id).state, 'requested');
});

test('止めている相手には、新しい依頼だけ 403（規格 4-2・6-1）', async () => {
  await api(B, shop.token, 'POST', '/api/me/status', { status: 'paused' });
  const s = await api(A, hanako.token, 'POST', '/api/matters', { to: shop.address, title: '予約', body: '1人です' });
  assert.equal(s.status, 502);
  assert.match(s.body.error, /403/);
  await api(B, shop.token, 'POST', '/api/me/status', { status: 'active' });
});

test('宛先がない・依頼がないときは 404', async () => {
  const s = await api(A, hanako.token, 'POST', '/api/matters', { to: `nobody@127.0.0.1:${PB}`, title: '予約', body: 'x' });
  assert.match(s.body.error, /404/);
});

// 署名のテスト：A のふりをした、にせの送り手
const inbox = `http://127.0.0.1:${PB}/federation/v0/inbox`;
const fakeMatter = (id) => ({ id, from: hanako.address, to: shop.address, title: 'にせ', body: 'x', created_at: new Date().toISOString() });

test('署名が無い・ちがう鍵の署名は 401（規格 6-3）', async () => {
  const body = JSON.stringify(fakeMatter('m_fake00001'));
  assert.equal((await fetch(`${inbox}/matters`, { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status, 401);
  const other = newKeyPair(A.store.data.keys.publicJwk.kid); // 同じ kid の、ちがう鍵
  const headers = signRequest({ method: 'POST', url: `${inbox}/matters`, body }, other.privateJwk);
  assert.equal((await fetch(`${inbox}/matters`, { method: 'POST', headers, body })).status, 401);
});

test('中身を書きかえると 401、古い署名も 401（規格 6-3）', async () => {
  const body = JSON.stringify(fakeMatter('m_fake00002'));
  const headers = signRequest({ method: 'POST', url: `${inbox}/matters`, body }, A.store.data.keys.privateJwk);
  const changed = body.replace('にせ', 'にせ2');
  assert.equal((await fetch(`${inbox}/matters`, { method: 'POST', headers, body: changed })).status, 401);
  const old = signRequest({ method: 'POST', url: `${inbox}/matters`, body }, A.store.data.keys.privateJwk, Date.now() - 10 * 60 * 1000);
  assert.equal((await fetch(`${inbox}/matters`, { method: 'POST', headers: old, body })).status, 401);
});

test('正しく署名した同じ出来事が2回届いても、2回目は何もしない（規格 5-4）', async () => {
  const s = await api(A, hanako.token, 'POST', '/api/matters', { to: shop.address, title: '予約', body: '5人です', options: ['月曜19時から'] });
  const ev = { event_id: 'ev_dup0000001', matter_id: s.body.id, type: 'message', from: hanako.address, text: 'よろしく', created_at: new Date().toISOString() };
  const body = JSON.stringify(ev);
  const url = `${inbox}/matters/${s.body.id}/events`;
  for (let i = 0; i < 2; i++) assert.equal((await fetch(url, { method: 'POST', headers: signRequest({ method: 'POST', url, body }, A.store.data.keys.privateJwk), body })).status, 202);
  assert.equal((await mine(B, shop)).find((m) => m.id === s.body.id).events.length, 1);
  const wrongUrl = `${inbox}/matters/m_other/events`;
  assert.equal((await fetch(wrongUrl, { method: 'POST', headers: signRequest({ method: 'POST', url: wrongUrl, body }, A.store.data.keys.privateJwk), body })).status, 400, 'URL と matter_id が違えば 400');
});

test('トークンが無い利用者の入口は 401', async () => {
  assert.equal((await fetch(`${A.base}/api/matters`)).status, 401);
});
