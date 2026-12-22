// 依頼と出来事の形の確かめと、状態の移り方（規格 5章）。

export const FIELD_TYPES = ['short_text', 'long_text', 'datetime', 'choice', 'number', 'money', 'email', 'address', 'url'];

/** 状態の移り方（規格 5-5）。[今の状態][出来事] → 次の状態 */
export const TRANSITIONS = {
  requested: { reply: 'replied', decline: 'declined', cancel: 'cancelled', message: 'requested' },
  replied: { confirm: 'confirmed', request_change: 'change_requested', cancel: 'cancelled', deliver: 'replied', message: 'replied' },
  change_requested: { reply: 'replied', decline: 'declined', cancel: 'cancelled', message: 'change_requested' },
  confirmed: { deliver: 'confirmed', message: 'confirmed' },
  declined: {},
  cancelled: {}
};

/** 出来事を送ってよい人（規格 5-4）。requester＝依頼する側、recipient＝依頼される側。 */
export const SENDER = {
  reply: 'recipient',
  decline: 'recipient',
  deliver: 'recipient',
  confirm: 'requester',
  request_change: 'requester',
  cancel: 'requester',
  message: 'either'
};

export const ADDRESS = /^([a-z0-9_-]{3,64})@([a-z0-9.-]+(?::\d+)?)$/;

export function parseAddress(address) {
  const m = String(address ?? '').toLowerCase().match(ADDRESS);
  return m ? { name: m[1], domain: m[2], address: `${m[1]}@${m[2]}` } : null;
}

const isStr = (v, max = 10_000) => typeof v === 'string' && v.length > 0 && v.length <= max;

function checkFields(list, name, isReply = false) {
  if (list === undefined) return null;
  if (!Array.isArray(list) || list.length > 10) return `${name} は10項目までの配列`;
  for (const f of list) {
    if (!f || !isStr(f.label, 30)) return `${name} の label は30文字まで`;
    if (!FIELD_TYPES.includes(f.type)) return `${name} の type が決まりにない`;
    if (f.type === 'choice' && !isReply && !(Array.isArray(f.choices) && f.choices.length >= 2 && f.choices.length <= 8)) return `${name} の choice には choices（2〜8個）が要る`;
    if (f.value !== undefined && f.value !== null && typeof f.value !== 'string') return `${name} の value は文字列`;
  }
  return null;
}

/** 依頼の中身を確かめる（規格 5-3）。問題があれば理由の文、なければ null。 */
export function checkMatter(m) {
  if (!m || typeof m !== 'object') return '中身が JSON の物ではない';
  if (!isStr(m.id, 100)) return 'id が無い';
  if (!parseAddress(m.from)) return 'from のアドレスの形がおかしい';
  if (!parseAddress(m.to)) return 'to のアドレスの形がおかしい';
  if (!isStr(m.title, 100)) return 'title が無い';
  if (!isStr(m.body)) return 'body が無い';
  if (m.options !== undefined && !(Array.isArray(m.options) && m.options.length <= 5 && m.options.every((o) => isStr(o, 500)))) return 'options は5つまでの文字列の配列';
  if (!isStr(m.created_at, 40) || Number.isNaN(Date.parse(m.created_at))) return 'created_at が日時ではない';
  return checkFields(m.fields, 'fields') ?? checkFields(m.reply_fields, 'reply_fields');
}

/** 出来事の中身を確かめる（規格 5-4）。 */
export function checkEvent(e) {
  if (!e || typeof e !== 'object') return '中身が JSON の物ではない';
  if (!isStr(e.event_id, 100)) return 'event_id が無い';
  if (!isStr(e.matter_id, 100)) return 'matter_id が無い';
  if (!(e.type in SENDER)) return 'type が決まりにない';
  if (!parseAddress(e.from)) return 'from のアドレスの形がおかしい';
  if (!isStr(e.created_at, 40) || Number.isNaN(Date.parse(e.created_at))) return 'created_at が日時ではない';
  if (e.type === 'reply') {
    const has = ['choice', 'choices', 'text', 'fields', 'proposal', 'condition'].some((k) => e[k] !== undefined);
    if (!has) return 'reply には choice・choices・text・fields・proposal・condition のどれかが要る';
    if (e.proposal !== undefined && (e.choice !== undefined || e.choices !== undefined)) return 'proposal と choice・choices は一緒に入れない';
    if (e.condition !== undefined && !isStr(e.condition, 500)) return 'condition は500文字まで';
    const f = checkFields(e.fields, 'fields', true);
    if (f) return f;
  }
  if (e.type === 'decline' && e.reason_kind !== undefined && !['busy', 'stranger', 'spam'].includes(e.reason_kind)) return 'reason_kind は busy・stranger・spam のどれか';
  return null;
}

/**
 * 出来事を当てはめる。当てはめられなければ { error: 409 }。
 * @param {{ state: string, from: string, to: string }} matter
 */
export function applyEvent(matter, event) {
  const next = TRANSITIONS[matter.state]?.[event.type];
  if (!next) return { error: 409, reason: `「${matter.state}」の依頼には「${event.type}」を受け付けない` };
  const who = SENDER[event.type];
  const sender = event.from.toLowerCase();
  const ok =
    (who === 'recipient' && sender === matter.to) ||
    (who === 'requester' && sender === matter.from) ||
    (who === 'either' && (sender === matter.to || sender === matter.from));
  if (!ok) return { error: 409, reason: 'この出来事は、この立場の人からは送れない（規格 5-4 の「送る人」）' };
  return { state: next };
}
