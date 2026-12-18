# 顧客Web：確認した製品差異

対象: qa-training-store `8791a11fcfe3618fe6984ae3a775453fdf76fa74`。Chrome for Testing `151.0.7922.34`、ループバックの automation build。模擬決済・合成データのみ。製品コード・仕様・本番データは未変更。各専用サーバーは停止し非到達を照合済み。

| Finding | 正式な期待 | 実観測・根拠 |
| --- | --- | --- |
| CUST-FIND-001 | [決済失敗の既定状態](https://github.com/ryu-yoshikawa-pro-vision/qa-training-store/blob/8791a11fcfe3618fe6984ae3a775453fdf76fa74/docs/spec/features/checkout-and-payment.md#L220) は失敗理由と再試行操作を表示 | 残高不足の新規合成決済2走と公式 `payment-declined` fixtureの利用拒否1走で、失敗説明は汎用のまま。選択肢の名前に原因を列挙することと、実際に発生した原因を知らせることは別。再試行と在庫不変は独立に確認済み。補助論理2条件の FAIL を製品指摘2件として数えない。根拠: `customer-supplemental-adjudication.json` と `customer-result-analysis.md`。 |
| CUST-FIND-002 | [注文一覧](https://github.com/ryu-yoshikawa-pro-vision/qa-training-store/blob/8791a11fcfe3618fe6984ae3a775453fdf76fa74/docs/spec/features/orders.md#L27) はタイムラインを一覧表示。 [注文詳細](https://github.com/ryu-yoshikawa-pro-vision/qa-training-store/blob/8791a11fcfe3618fe6984ae3a775453fdf76fa74/docs/spec/features/orders.md#L61) での表示要件は別。 | 同一合成注文を通常管理UIで支払い済み→発送準備中に変更。本人の詳細では「発送準備待ちになりました」と「発送準備中になりました」の両方が見える。本人一覧の同じカードには正しい注文番号・合計・現在の「発送準備中」のみ。以前の「発送準備待ち」が見えず、一覧タイムラインのassertionがFAIL。他方、一覧から詳細へ辿ることは正常。 |

## CUST-FIND-002 の証跡整合と再確認

- Wave3初回は配布seedで1履歴しか存在せず、2履歴という前提の検証自体が成立していない。初回の当該FAILは製品の再現回数・証跡に足さない。サジェストの初回セレクタ調整も製品指摘ではない。
- Wave3限定再試行 `TC-CUST-W3-023-TIMELINE` は既存の通常管理画面の操作で2履歴を生成し、**顧客の注文詳細で2履歴の存在を先に確認**したあと一覧の不足を確認した。同版実行レシート `customer-wave3-execution-results.json`、対象固定ブラウザ証跡、テストソース120–134行、初回と再試行で別の報告書・エラーコンテキストを保持。
- 再試行 Playwright JSON SHA-256: `e1d52226ac92514a7f7cea8e398003b05c4c1bcdbf8be5bb600d6111a6257881`。初回 SHA-256: `ae5c10a2d7ea8e07144e008b748c2354d33d7ebd01fdaa17fc7d1f9525da2a25`。再試行のブラウザ実行実績は論理13件の最終12 PASS・1 FAILで集計済み。
- 製品担当への提案: 一覧に過去を含む進捗を出すか、詳細のみを正式とする仕様変更を明示して調整する。製品変更・修正確認・外部Issue登録は本作業では未実施。
