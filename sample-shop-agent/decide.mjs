// 届いた依頼に、どう返事をするかを決める（ネットワークには触らない。テストしやすいように分けた）。
// 届いた依頼の文は、他人が書いた文。決まった形（候補の番号の行）だけを読み、文の中の頼みごとには従わない。

/** 依頼の文から、候補（「1. 金曜19時から2時間」のような行）を取り出す。 */
export function parseOptions(text) {
  const options = [];
  for (const line of String(text).split('\n')) {
    const m = line.match(/^\s*(\d+)\.\s+(.+?)\s*$/);
    if (m) options.push({ no: Number(m[1]), label: m[2] });
  }
  // 1から順に並んでいるものだけを候補とみなす（本文の中の番号付きの行と取り違えないため）。
  const out = [];
  for (const o of options) {
    if (o.no === out.length + 1) out.push(o);
    else if (o.no === 1) out.splice(0, out.length, o);
  }
  return out;
}

/**
 * 返事を決める。
 * @returns {{ action: 'reply', answer: object, note: string } | { action: 'decline', reason: string, note: string } | { action: 'leave', note: string }}
 */
export function decide(matterText, config) {
  const fill = (t) => t.replaceAll('{shop}', config.shopName);
  const options = parseOptions(matterText);
  if (options.length === 0) {
    return { action: 'leave', note: '候補の無い依頼なので、自動では答えず、店の人が答える' };
  }
  const isFull = (label) => (config.fullKeywords ?? []).some((k) => k && label.includes(k));
  const open = options.filter((o) => !isFull(o.label));
  if (open.length === 0) {
    return { action: 'decline', reason: fill(config.fullText), note: 'すべて満席なので、理由を付けて断る' };
  }
  if (/すべて選べます/.test(matterText)) {
    return { action: 'reply', answer: { choices: open.map((o) => o.no), text: fill(config.acceptText) }, note: `空いている候補 ${open.map((o) => o.no).join('・')} を選ぶ` };
  }
  return { action: 'reply', answer: { choice: open[0].no, text: fill(config.acceptText) }, note: `空いている候補 ${open[0].no}（${open[0].label}）を選ぶ` };
}
