#!/usr/bin/env node
// 登録なしで試す：自分のパソコンの中に2つのネットワークを立て、依頼 → 返事 → 確定を1回流して見せる。
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNetwork } from '../src/network.mjs';

// npm run demo:en で、英語の文を出す。
const EN = process.argv.includes('--en');
const t = (ja, en) => (EN ? en : ja);

const PA = Number(process.env.DEMO_PORT_A ?? 5301);
const PB = Number(process.env.DEMO_PORT_B ?? 5302);
for (const [k, v] of [['DEMO_PORT_A', PA], ['DEMO_PORT_B', PB]]) {
  if (!Number.isInteger(v) || v < 1 || v > 65535) {
    console.error(t(`${k} には 1〜65535 の数字を入れてください。`, `${k} must be a number from 1 to 65535.`));
    process.exit(1);
  }
}
if (PA === PB) {
  console.error(t('DEMO_PORT_A と DEMO_PORT_B には、別の番号を入れてください。', 'DEMO_PORT_A and DEMO_PORT_B must be different.'));
  process.exit(1);
}
const dir = mkdtempSync(join(tmpdir(), 'constella-demo-'));
const say = (s) => console.log(s);

async function api(net, token, method, path, body) {
  const res = await fetch(`${net.base}${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json();
  if (res.status >= 300) throw new Error(t(`${method} ${path} が ${res.status} を返しました：${json.error ?? ''}`, `${method} ${path} returned ${res.status}: ${json.error ?? ''}`));
  return json;
}
const find = async (net, who, id) => (await api(net, who.token, 'GET', '/api/matters')).matters.find((m) => m.id === id);

const A = createNetwork({ domain: `127.0.0.1:${PA}`, name: t('ネットワークA', 'Network A'), operator: t('見本A', 'Sample A'), contact: 'a@example.com', dataFile: join(dir, 'a.json'), insecureHttp: true });
const B = createNetwork({ domain: `127.0.0.1:${PB}`, name: t('ネットワークB', 'Network B'), operator: t('見本B', 'Sample B'), contact: 'b@example.com', dataFile: join(dir, 'b.json'), insecureHttp: true });
let sa, sb;
try {
  sa = await A.listen(PA);
  sb = await B.listen(PB);
  const hanako = A.addAgent('hanako', t('山田 花子', 'Hanako Yamada'));
  const shop = B.addAgent('ekimae', t('駅前食堂', 'Ekimae Diner'));
  say(t('2つのネットワークを立てました（登録は要りません。このパソコンの中だけで動きます）', 'Started two networks (no sign-up needed; everything runs on this computer)'));
  say(t(`  ネットワークA：${A.base}　利用者 ${hanako.address}`, `  Network A: ${A.base}  user ${hanako.address}`));
  say(t(`  ネットワークB：${B.base}　利用者 ${shop.address}\n`, `  Network B: ${B.base}  user ${shop.address}\n`));

  const sent = await api(A, hanako.token, 'POST', '/api/matters', { to: shop.address, title: t('予約', 'Reservation'), body: t('4人で予約したいです', 'A table for 4, please'), options: t(['金曜19時から2時間', '金曜19時半から2時間'], ['Friday 7:00 pm, 2 hours', 'Friday 7:30 pm, 2 hours']) });
  say(t(`1. 花子さん → 駅前食堂：依頼「予約」を送りました（候補 1. 金曜19時から2時間　2. 金曜19時半から2時間）`, '1. Hanako -> Ekimae Diner: sent the request "Reservation" (options: 1. Friday 7:00 pm, 2 hours  2. Friday 7:30 pm, 2 hours)'));
  const atShop = await find(B, shop, sent.id);
  say(t(`   駅前食堂に届きました（状態：${atShop.state}）。届け先のネットワークは、送り手の署名を確かめてから受け取っています。`, `   Delivered to Ekimae Diner (state: ${atShop.state}). The receiving network checked the sender's signature before accepting it.`));

  await api(B, shop.token, 'POST', `/api/matters/${encodeURIComponent(atShop.ref)}/events`, { type: 'reply', choice: 2, text: t('ご予約を承りました。', 'Your table is booked.') });
  const atHanako = await find(A, hanako, sent.id);
  say(t(`2. 駅前食堂 → 花子さん：「2. 金曜19時半から2時間」で返事をしました（花子さんの側の状態：${atHanako.state}）`, `2. Ekimae Diner -> Hanako: replied with "2. Friday 7:30 pm, 2 hours" (state on Hanako's side: ${atHanako.state})`));

  await api(A, hanako.token, 'POST', `/api/matters/${encodeURIComponent(atHanako.ref)}/events`, { type: 'confirm' });
  const done = await find(B, shop, sent.id);
  say(t(`3. 花子さんが確定しました（駅前食堂の側の状態：${done.state}）\n`, `3. Hanako confirmed (state on the diner's side: ${done.state})\n`));
  say(t('ここまでの依頼は、名刺（/.well-known/constella-network.json）と署名つきの届け先（/federation/v0/inbox/...）だけでやりとりしています。', 'The networks used only the network card (/.well-known/constella-network.json) and the signed inbox (/federation/v0/inbox/...).'));
  say(t('自分で1つずつ送ってみるときは、README の「1. 自分のパソコンで、2つのネットワークを立てて試す」へ進んでください。', 'To send each message yourself, see "1. Run two networks on your own computer" in README.en.md.'));
} catch (e) {
  console.error(t(`試しに失敗しました：${e.message}`, `The demo failed: ${e.message}`));
  if (e.code === 'EADDRINUSE') console.error(t('ポートが使われています。DEMO_PORT_A と DEMO_PORT_B で別の番号を指定してください。', 'A port is in use. Set DEMO_PORT_A and DEMO_PORT_B to other numbers.'));
  process.exitCode = 1;
} finally {
  sa?.close();
  sb?.close();
  rmSync(dir, { recursive: true, force: true });
}
