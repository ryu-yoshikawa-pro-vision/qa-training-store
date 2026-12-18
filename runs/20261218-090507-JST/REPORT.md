# Scenario Shop 業務シナリオの実QA

## 結論

- デスクトップChromiumの実ブラウザで、購入導線の代表ケース **7/7 合格**。未実行0、失敗0、再試行0。実決済・本番操作なし。
- 既存Playwright E2Eの実行。探索的QA・外部配布・正式な受講評価ではない。

## 対象・環境

- 研修ストアの固定版: `6950499244121acdcf8e7df1ad8d86145b1cc9cd`。マージ済みスキル: `7557eb3c4eedcedbb9bb018de1afa16f8ac16908`。
- 経路: `qa-workflow` → `e2e-test-execution` → `e2e-test-reporting`。初回の環境異常のみ `e2e-test-result-analysis` で切り分けた。仕様の対応関係は下表に限定。
- Linux / Playwright 1.62.0 / Chrome for Testing Headless Shell 160.0.8195.19。Playwright付属のブラウザは取得できなかったため、リポジトリ設定の実行ファイル指定を使用。標準同梱版での再現は未確認。
- ローカルの `http://127.0.0.1:18137`。automation向けWebビルドを使用。合成データ、アプリ内モック決済、ゲストと一般会員のみ。
- 実行UTC: 2026-12-18T00:09:34Z ～ 2026-12-18T00:09:59Z。事前・事後の追跡対象ファイル差分なし。

## 実行条件・結果

```sh
corepack pnpm install --frozen-lockfile
EXPO_PUBLIC_APP_ENV=automation EXPO_PUBLIC_BUILD_KIND=automation EXPO_PUBLIC_TEST_MODE=true EXPO_PUBLIC_DEFAULT_SEED=default corepack pnpm run build:web
PLAYWRIGHT_BASE_URL=http://127.0.0.1:18137 node --import tsx scripts/serve-web-dist.ts
# 別プロセス。取得済みChrome実行ファイルはPLAYWRIGHT_CHROMIUM_EXECUTABLEで指定。
PLAYWRIGHT_BASE_URL=http://127.0.0.1:18137 PLAYWRIGHT_SKIP_WEB_SERVER=true corepack pnpm exec playwright test e2e/web/phase1-required.spec.ts --project=chromium --grep '0[1-7] ' --workers=1 --retries=0 --repeat-each=1 --reporter=list,json,html --trace=on
```

- 上記は再現用の基本コマンド。実測時はPlaywright APIの生値を保存する補助reporterを追加し、JSON、HTML、traceを非公開出力先に指定した。
- Playwright `FullResult.status`: `passed`（API）。CLI終了コード: `0`（プロセス）。run-level error: 0件（標準JSON）。
- logical primary 7、resolved TestCase 7、開始 7、attempt 7（初回のみ）。
- 実効設定: globalSetupなし／project依存なし／Playwright管理のwebServerなし／globalTeardownなし。対象フィクスチャのリセットとブラウザcontextの片付けはrunner内。
- 事前に未使用だったloopbackポートで実行担当が専用サーバーを起動。既存サーバーを再利用しなかった。終了後、所有PIDとポートの消失を確認。
- 副作用上限: 隔離ブラウザcontext 7、シナリオreset 8、合成配送先作成 2、モック決済操作 3、外部課金 0。テスト終了後にサーバー停止、追跡対象ソース変更なし。

## 仕様・実行・証跡の対応

すべてのE2E実装は [phase1-required.spec.ts](../../e2e/web/phase1-required.spec.ts)。01〜07は既存テスト名の接頭辞であり、正式TC IDではない。公開用の実行結果は [e2e-result.json](e2e-result.json) に保存した。

| 対象 | 期待して確認した挙動 | 仕様の参照 | 開始 | TestResult.status | expectedStatus | TestCase.outcome() | attempt履歴 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 01 商品検索・絞り込み・詳細・カート追加 | AC-STOREFRONT-002/003の検索・詳細の一部と、追加導線 | [storefront.md](../../docs/spec/features/storefront.md) | 開始 | passed | passed | expected | passed (retry 0) |
| 02 カート数量変更・上限超過拒否・削除 | AC-CART-001の代表上限。数量反映と空カートを画面で確認 | [cart.md](../../docs/spec/features/cart.md) | 開始 | passed | passed | expected | passed (retry 0) |
| 03 会員ログインとゲストカート統合 | AC-CART-002の別商品統合。重複・上限の全組合せは対象外 | [cart.md](../../docs/spec/features/cart.md) | 開始 | passed | passed | expected | passed (retry 0) |
| 04 モック決済成功と注文確定 | AC-CHECKOUT-003の成功経路。完了画面と注文・決済・カート・Checkoutの状態 | [checkout-and-payment.md](../../docs/spec/features/checkout-and-payment.md) | 開始 | passed | passed | expected | passed (retry 0) |
| 05 モック決済拒否からの再試行 | AC-CHECKOUT-003の拒否画面、注文詳細経由の再試行と完了遷移 | [checkout-and-payment.md](../../docs/spec/features/checkout-and-payment.md) | 開始 | passed | passed | expected | passed (retry 0) |
| 06 価格・在庫変更と古いCheckoutの差戻し | AC-CART-003とAC-CHECKOUT-002の代表例。案内・カートへの差戻し | [checkout-and-payment.md](../../docs/spec/features/checkout-and-payment.md) | 開始 | passed | passed | expected | passed (retry 0) |
| 07 注文一覧・配送状態・再読込からの復帰 | 注文詳細と配送状態の表示、支払済みの処理中画面を再読込した場合の完了遷移 | [orders.md](../../docs/spec/features/orders.md) | 開始 | passed | passed | expected | passed (retry 0) |

## 初回の異常と切り分け

- 初回runはPlaywrightが起動し、7件すべて `failed` / `unexpected`、CLI終了コード1。最初の異常は全件で同じで、動画収録用FFmpeg不足のため `browserContext.newPage` で停止した。業務画面には未到達。製品の失敗とは判定しない。
- `e2e-test-result-analysis` に従い、FFmpegをPlaywright公式配布経路から追加し、同じSUT・ビルド・ケース・ブラウザ・動画設定で、証跡出力先だけを分けて再実行した。SUT・テストは変更なし。
- 初回と環境復旧後は別run。Playwrightのretry、flaky、初回PASSへの置き換えには算入しない。[公開用JSONの priorRun](e2e-result.json) に初回観測を残した。

## 証跡と残存リスク

- 標準JSONとPlaywright APIの結果を、名前、project、outcome、期待状態、attempt数・status・retry・durationで照合した。公開用JSONには安全な項目のみ選択し、標準JSONのハッシュを記録。生ログ、HTML、trace、画像、アカウント・配送先情報は追跡対象外。
- 今回の範囲では不具合は検出されなかった。二重確定防止・在庫減算の網羅、全境界ケース、Firefox/WebKit、ネイティブ、実決済、本番の業務受入は未実施。

- Progress: 100% (4/4)。実QA成果物の作成まで。PR側のCIとマージは別扱い。
