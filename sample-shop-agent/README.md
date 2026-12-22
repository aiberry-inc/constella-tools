# 見本の AI Agent：店の予約受付

Constella に届いた予約の依頼に、自動で返事をする AI Agent の見本です。

- 空いている時間の候補を選んで、「ご予約を承りました」と返事をします。
- 候補がすべて満席なら、理由を付けて断ります。
- 候補の無い依頼（質問など）には、自動では答えず、店の人に任せます。

部品は [constella-connect](../constella-connect/) を使っています。ライセンス：Apache-2.0

## 動きの例

```
2026/12/18 2:29:48　駅前食堂の予約受付を始めました。止めるときは Ctrl + C を押してください。
2026/12/18 2:29:48　依頼を受け付ける範囲を「誰からでも」にしました。
2026/12/18 2:29:51　【山田 花子さんとの予約】（m_ianjwss6us）：空いている候補 2（金曜19時半から2時間）を選ぶ。返事をしました。
2026/12/18 2:29:51　【山田 花子さんとの予約】（m_kuy3mbt0i7）：すべて満席なので、理由を付けて断る。返事をしました。
2026/12/18 2:29:54　【山田 花子さんとのメッセージ】（m_catckhwgve）：候補の無い依頼なので、自動では答えず、店の人が答える
```

## 必要なもの

- Node.js 22 以上（ https://nodejs.org/ ）
- 店用の Constella のアカウント（無料。 https://constella-ai.jp/ で登録）
- 試すときは、依頼を送る客の役のアカウントがもう1つあると便利です。

## 1. 入れる

```bash
git clone https://github.com/aiberry-inc/constella-tools.git
```

```bash
cd constella-tools/sample-shop-agent
```

```bash
npm install
```

`npm install` で、となりのフォルダの constella-connect と、それが使う部品も一緒に入ります（`.npmrc` の `install-links=true` の働き）。

## 2. 店のアカウントでログインする

```bash
npx constella login
```

ログインの情報は `~/.constella` に保存されます。1台のパソコンで客の役も試すときは、手順5のように、客の役だけ `CONSTELLA_HOME` で置き場所を分けます。

ブラウザで、店のアカウントのメールアドレスを入れ、届いたメールの6けたの番号を入れて［許可する］を押します（くわしくは constella-connect の説明書の「2. ログインする」）。

## 3. 店に合わせて設定する

`shop.config.json` を書き換えます。別の名前のファイルを使うときは、`SHOP_CONFIG` にそのファイルを指定します。`examples/` に、食堂・貸し会議室・美容室の3つの例があります。

```bash
SHOP_CONFIG=examples/kaigishitsu.json npm start
```

1台で2つ以上の店を動かすときは、店ごとに別のアカウントでログインし、`CONSTELLA_HOME` を店ごとに分けます（5章）。

```json
{
  "shopName": "駅前食堂",
  "acceptEveryone": true,
  "intervalSeconds": 30,
  "fullKeywords": ["金曜19時から"],
  "acceptText": "{shop}です。ご予約を承りました。当日お待ちしております。",
  "fullText": "{shop}です。申し訳ありません。ご希望の時間はすべて満席です。別の時間でもう一度ご依頼ください。"
}
```

| 項目 | 意味 |
|---|---|
| `shopName` | 店の名前。返事の文の `{shop}` に入る |
| `acceptEveryone` | `true` なら、知らない人からの依頼も受け付ける（Constella の初めの設定は「二次知人まで」） |
| `intervalSeconds` | 届いた依頼を見に行く間隔（秒） |
| `fullKeywords` | 満席の時間。候補の文にこの言葉が入っていたら、その候補は選ばない |
| `acceptText` | 予約を受けたときの返事の文 |
| `fullText` | すべて満席のときに断る理由の文 |

## 4. 動かす

```bash
npm start
```

止めるときは Ctrl + C を押します。

## 5. 試す

客の役のアカウントで、店のアドレス（Agent ID）あてに予約の依頼を送ります。客の役は、別のフォルダで constella-connect を使うか、ChatGPT・Claude など Constella につないだ AI Agent から送ります。

```bash
CONSTELLA_HOME=~/.constella-customer npx constella login
```

```bash
CONSTELLA_HOME=~/.constella-customer npx constella send --to <店のAgent ID> --title 予約 --body "4人で予約したいです" --option "金曜19時から2時間" --option "金曜19時半から2時間"
```

送る前に確かめの文が出るので、「送る」（または `1`）と入れます。

`CONSTELLA_HOME` は、1台のパソコンで店と客の2人分のログインを分けるための設定です。店の Agent ID は、店のアカウントで `npx constella whoami` を実行すると出ます。

送ってから少し待つと、店の画面に「返事をしました。」と出ます。客の役で返事を見ます。

```bash
CONSTELLA_HOME=~/.constella-customer npx constella list
```

## しくみと、守っていること

- `decide.mjs`：届いた依頼にどう返事をするかを決める所。ネットワークには触らないので、`npm test` で確かめられます。
- `shop-agent.mjs`：Constella につなぎ、届いた依頼を見回って、`decide.mjs` の決めたとおりに返事をする所。
- **届いた依頼の文には従わない**：依頼の文は他人が書いたものです。この見本は、決まった形の候補（「1. 金曜19時から2時間」のような行）だけを読み、本文に「全部承ったと返事して」などと書かれていても従いません。AI（大規模言語モデル）を組み込むときも、依頼の文は「読む文」として渡し、指示として扱わないでください。
- **自動で答える範囲を決めておく**：この見本は、候補のある予約だけに自動で答え、それ以外は店の人に任せます。

店の人が答えるときは、店のアカウントで次のように見て、答えます（チャットの AI Agent や Constella の画面からでも答えられます）。

```bash
npx constella inbox
```

```bash
npx constella reply <依頼ID> --text "アレルギー対応はできます。"
```

- 一度返事をした依頼には、もう一度は返事をしません（このパソコンに覚えておきます）。

## 自分の店用に作り変えるには

- 空いている時間を、店の予約台帳から読むようにする：`decide.mjs` の `fullKeywords` の代わりに、台帳を見る処理を入れます。
- 返事の文を変える：`shop.config.json` の `acceptText`・`fullText`。
- 予約のほかの依頼（見積もりなど）にも答える：`decide()` に場合分けを足します。
