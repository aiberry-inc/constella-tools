import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { forPerson, splitMatters } from '../src/index.mjs';
import { FileStore, defaultStorePath } from '../src/store.mjs';

const INBOX = `Constellaからメッセージが届いているので、共有します。
【佐藤さんとの予約】
12/17 22:34　佐藤 一郎さんから、予約の依頼が届きました。
依頼：金曜19時から4人で予約したいです。
希望
1. 金曜19時から2時間
2. 金曜19時半から2時間
（依頼ID：m_vfh5z3qga8）
【田中さんとの見積もり】
依頼：見積もりをください。
（依頼ID：m_abc1234567）`;

test('届いた依頼の文を、依頼ごとに分ける', () => {
  const ms = splitMatters(INBOX);
  assert.equal(ms.length, 2);
  assert.equal(ms[0].id, 'm_vfh5z3qga8');
  assert.ok(ms[0].text.startsWith('【佐藤さんとの予約】'));
  assert.ok(ms[0].text.includes('2. 金曜19時半から2時間'));
  assert.ok(!ms[0].text.includes('依頼ID'));
  assert.equal(ms[1].id, 'm_abc1234567');
  assert.equal(ms[1].text, '【田中さんとの見積もり】\n依頼：見積もりをください。');
});

test('依頼が無いときは空', () => {
  assert.deepEqual(splitMatters('届いている依頼はありません。'), []);
});

test('AI あての行から下は、本人に見せない', () => {
  assert.equal(forPerson('送りました。\n（AI へ）依頼ID：m_x\n次の行'), '送りました。');
  assert.equal(forPerson('送りました。\n（AI あて）以後この会話で…'), '送りました。');
  assert.equal(forPerson('そのまま'), 'そのまま');
});

test('ログインの情報は、ホストごとのファイルに、自分だけが読める形で置く', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cst-'));
  const p = defaultStorePath('https://constella-ai.jp/mcp', dir);
  assert.equal(p, join(dir, 'constella-ai.jp.json'));
  const s = new FileStore(p);
  s.set('tokens', { access_token: 'x' });
  assert.deepEqual(s.get('tokens'), { access_token: 'x' });
  if (process.platform !== 'win32') assert.equal(statSync(p).mode & 0o777, 0o600);
  s.set('tokens', undefined);
  assert.equal(s.get('tokens'), undefined);
  s.clear();
  assert.deepEqual(s.read(), {});
});
