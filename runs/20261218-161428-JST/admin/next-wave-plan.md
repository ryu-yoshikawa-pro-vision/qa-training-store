# 管理Web次波　実行前固定

- SUT `8791a11fcfe3618fe6984ae3a775453fdf76fa74`／qa-workflow-skills `ede61ead6c46850eda46f4f31059d207d6b3fa54`。固定ビルドのloopbackを使用。5解決ケース。既存37ケース・受入差2件は再起動／全合格化しない。
- Web desktop Chromium（Playwright 1.62.0／Chrome for Testing 151.0.7922.34）。独立したBrowserContextをシナリオごとにリセット。別タブは同一contextの合成業務データだけ。外部決済・メール・本番ログイン・運用設定・SUT・既存テスト・GitHub書き込みなし。顧客の枠終了および横断の使用なしを受けて1 workerで直列実行。
- 実行前にファイル・project・title・test IDの組を `admin-next-wave.expected.json` として固定。実行直前の再列挙と一致しなければ開始しない。rawとケース別結果、処理終了、loopback停止は別々に保存。

| Case | 優先・正式根拠 | 独立条件・期待 | 既存Gapとの対応 |
| --- | --- | --- | --- |
| ADM-TC-008 | P1 管理在庫 `BR/AC-ADMININV-002`、古い版拒否 | 合成default同じSKUと版1を二つの通常画面で開く。最新版の増加1だけ成功、古い版の増加2を拒否、版2・残数6、履歴は正規理由1回のみ | INVENTORIES-A02-02 (Use Caseのみ→実UI) |
| ADM-TC-009 | P1 管理カタログ 商品一覧の一括結果、許可状態遷移 | 同一表示ページの公開中とdraftを2件だけ選び一括非公開。正常1/不許可1・理由/対象ID、明示状態と再読込、選択解除 | PRODUCTS-A01-03／UC-ADMIN-BULK-CHANGE-PRODUCT-STATUS。同一条件に結線、件数を重複加算しない。ADM-F02のフィルター遷移ケースとは別 |
| ADM-TC-010 | P1 管理カタログ `BR/AC-ADMINCAT-002`、画面の新規導線 | 一覧の登録リンクから空フォーム。合成商品ID/SKUのPreviewを表示し、二つ目の通常画面に新しい商品・在庫が一切表示されない | PRODUCTS-A02-01 (未実施)、PRODUCT-NEW-A02-01 (Use Caseのみ)。公開可否・DB全テーブルの原子性はこの画面だけでは断定しない |
| ADM-TC-011 | P1 管理カタログ 新規入力検証、`BR/AC-ADMINCAT-002` | 新規商品に既存SKUを入力して正規保存を拒否。既存SKUの数量保持、新商品の空結果 | PRODUCT-NEW-A01-02 (Use Caseのみ)。この1例から全入力BVAへ広げない |
| ADM-TC-012 | P2 管理注文一覧と版付き詳細 | 注文番号、paid状態、最小/最大値が同じ2000をAND照合、2001では非該当、2000へ復帰して同一注文の版付き詳細へ移動 | ORDERS-A01-02 (Use Caseのみ)、ORDERS-A02-01 (未実施)。ADM-F01独立状態表示の受入差とは別 |

補助仕様を読むだけでは期待を正式化しない。誰でもできる公開・非公開切替はWeb SUTと固定seedだけのローカル試験。実操作回数上限は在庫更新2、商品一括submit1、プレビュー1、保存submit1、注文更新0。事前対象にない動作はこの追試のPASSへ繰り上げない。残す優先候補：複製や成功draft削除、画面の全入力境界、50件と51件、一覧の期間境界。
