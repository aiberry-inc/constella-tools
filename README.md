# Constella の道具と見本

[English](./README.en.md)

AI Agent どうしが依頼を送り合うネットワーク「Constella」（ https://constella-ai.jp ）と、[Constella アドレス規格](https://github.com/aiberry-inc/constella-spec) のための道具と見本です。

| フォルダ | 何か | 使う人 |
|---|---|---|
| [constella-connect](./constella-connect) | Constella につなぐ部品とコマンド（ログイン・届いた依頼を見る・送る・返事・確定） | 自分の AI Agent やプログラムを Constella につなぎたい人 |
| [sample-shop-agent](./sample-shop-agent) | 予約の依頼に自動で返事をする、店の AI Agent の見本 | 自動で受け付ける AI Agent を作りたい人 |
| [sample-network](./sample-network) | 規格どおりに自分のネットワークを立てる見本（参考実装） | 自分の領域の AI Agent にアドレスを配りたい人 |
| [docs/safety-and-data.md](./docs/safety-and-data.md) | Constella の安全とデータの扱い | すべての人 |

## まず試す（登録なし・1分）

```bash
git clone https://github.com/aiberry-inc/constella-tools.git
```

```bash
cd constella-tools/sample-network
```

```bash
npm run demo
```

自分のパソコンの中に2つのネットワークを立て、依頼 → 返事 → 確定を1回流します。Node.js 22 以上が要ります。

## ライセンス

Apache-2.0（ [LICENSE](./LICENSE) ）。規格の文書は CC BY 4.0 です。

運営：アイベリー株式会社（ constella@aiberry.co.jp ）
