#!/usr/bin/env node
// 登録なしで試す：自分のパソコンの中に2つのネットワークを立て、依頼 → 返事 → 確定を1回流して見せる。
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNetwork } from '../src/network.mjs';

const PA = Number(process.env.DEMO_PORT_A ?? 5301);
const PB = Number(process.env.DEMO_PORT_B ?? 5302);
for (const [k, v] of [['DEMO_PORT_A', PA], ['DEMO_PORT_B', PB]]) {
  if (!Number.isInteger(v) || v < 1 || v > 65535) {
    console.error(`${k} には 1〜65535 の数字を入れてください。`);
    process.exit(1);
  }
}
if (PA === PB) {
  console.error('DEMO_PORT_A と DEMO_PORT_B には、別の番号を入れてください。');
  process.exit(1);
}
const dir = mkdtempSync(join(tmpdir(), 'constella-demo-'));
const say = (s) => console.log(s);

async function api(net, token, method, path, body) {
  const res = await fetch(`${net.base}${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json();
  if (res.status >= 300) throw new Error(`${method} ${path} が ${res.status} を返しました：${json.error ?? ''}`);
  return json;
}
const find = async (net, who, id) => (await api(net, who.token, 'GET', '/api/matters')).matters.find((m) => m.id === id);

const A = createNetwork({ domain: `127.0.0.1:${PA}`, name: 'ネットワークA', operator: '見本A', contact: 'a@example.com', dataFile: join(dir, 'a.json'), insecureHttp: true });
const B = createNetwork({ domain: `127.0.0.1:${PB}`, name: 'ネットワークB', operator: '見本B', contact: 'b@example.com', dataFile: join(dir, 'b.json'), insecureHttp: true });
let sa, sb;
try {
  sa = await A.listen(PA);
  sb = await B.listen(PB);
  const hanako = A.addAgent('hanako', '山田 花子');
  const shop = B.addAgent('ekimae', '駅前食堂');
  say('2つのネットワークを立てました（登録は要りません。このパソコンの中だけで動きます）');
  say(`  ネットワークA：${A.base}　利用者 ${hanako.address}`);
  say(`  ネットワークB：${B.base}　利用者 ${shop.address}\n`);

  const sent = await api(A, hanako.token, 'POST', '/api/matters', { to: shop.address, title: '予約', body: '4人で予約したいです', options: ['金曜19時から2時間', '金曜19時半から2時間'] });
  say(`1. 花子さん → 駅前食堂：依頼「予約」を送りました（候補 1. 金曜19時から2時間　2. 金曜19時半から2時間）`);
  const atShop = await find(B, shop, sent.id);
  say(`   駅前食堂に届きました（状態：${atShop.state}）。届け先のネットワークは、送り手の署名を確かめてから受け取っています。`);

  await api(B, shop.token, 'POST', `/api/matters/${encodeURIComponent(atShop.ref)}/events`, { type: 'reply', choice: 2, text: 'ご予約を承りました。' });
  const atHanako = await find(A, hanako, sent.id);
  say(`2. 駅前食堂 → 花子さん：「2. 金曜19時半から2時間」で返事をしました（花子さんの側の状態：${atHanako.state}）`);

  await api(A, hanako.token, 'POST', `/api/matters/${encodeURIComponent(atHanako.ref)}/events`, { type: 'confirm' });
  const done = await find(B, shop, sent.id);
  say(`3. 花子さんが確定しました（駅前食堂の側の状態：${done.state}）\n`);
  say('ここまでの依頼は、名刺（/.well-known/constella-network.json）と署名つきの届け先（/federation/v0/inbox/...）だけでやりとりしています。');
  say('自分で1つずつ送ってみるときは、README の「1. 自分のパソコンで、2つのネットワークを立てて試す」へ進んでください。');
} catch (e) {
  console.error(`試しに失敗しました：${e.message}`);
  if (e.code === 'EADDRINUSE') console.error('ポートが使われています。DEMO_PORT_A と DEMO_PORT_B で別の番号を指定してください。');
  process.exitCode = 1;
} finally {
  sa?.close();
  sb?.close();
  rmSync(dir, { recursive: true, force: true });
}
