# 管理Web QA：仕様・リスク・ケース設計

対象は固定 `qa-training-store@8791a11fcfe3618fe6984ae3a775453fdf76fa74`、Skillは `qa-workflow-skills@ede61ead6c46850eda46f4f31059d207d6b3fa54`。管理Web＋ロール境界・顧客反映。SUT・製品仕様の変更なし。全自動承認ではなく、全体のowner判断とは独立したサブスコープ証跡。

## スコープ確定

- `feature-analysis` の固定Git tree取得: 3,035 paths、未取得0、`complete_file_listing=true`。浅いcheckoutなので旧SHA→HEADの全Git差分取得ではない（`complete_change_listing=false`）。旧機能台帳の抽出範囲・意味分類を下記で独立確認する。3,035は機能数ではない。
- 正式分母：`docs/spec/screen-catalog.md` のProduct管理Web 12画面。`SCREEN-ADMIN-TEST-CONTROL` は隔離fixture入口のみ、正式製品の分母外。不具合調査のために本番や実アカウントを使用しない。
- 期待根拠：管理カタログ・管理在庫・管理注文・管理ユーザー・レビューの主仕様と、横断のロール、状態、UI/UX契約。旧 `supported-behaviors.json` はIDと抜けを探すための補助。旧記載から期待を引き継がない。例：旧台帳の「在庫ありに1〜5が混ざる」は、現行の排他分類を実行で確認する。
- 実効ロール：有効operator/adminにはストア管理、ユーザー管理は有効adminのみ。権限未充足者には通常の禁止・ログインを表示。管理操作は1024px以上。1023px以下は通常の管理ボタンを提供せず離脱／警告。iOS/Androidの管理UIは仕様対象外。タブレットのvisual fixture 1024pxと、製品ブレークポイントの768〜1023pxを同義に扱わない。
- 顧客反映の境界：合成ローカルデータのみで、在庫→商品詳細、レビューvisibility→公開面と注文詳細、配送→注文詳細、rank→チェックアウト再計算／カート保持、停止／ロール変更→正規ログイン・セッション切替。攻撃や既知脆弱性再現は不実施。

## QA要求・設計トレース

| 要求ID・根拠 | 失敗の影響／条件 | ケース・実行候補 | 残る判断 |
| --- | --- | --- | --- |
| ADM-R01 管理概要・ナビ／admin-catalog・ui-ux-contract | 操作不可・ロール誤表示。admin/operator × 320/390/1023/1024、指標と直近注文 | ADM-TC-001（role別）、Phase1 Admin Side Navigation、管理概要Vitest | 視覚一致、全管理画面横断のキーボード動線 |
| ADM-R02 商品入力・Preview・編集／BR/AC-ADMINCAT-002 | 下書き外で保存や既存在庫喪失。正常、空欄、重複、非整数／過長、参照あり、失敗rollback | Phase1 09/10、Flow F/F-2/F-3、admin-product-use-cases / admin-product-pages | 全入力境界を全Web幅では未計測。補助仕様のフィルター詳細は正式な程度を分離 |
| ADM-R03 商品状態／BR/AC-ADMINCAT-001 | 不完全公開や販売終了後復帰。前提5項目・状態遷移・取消／確定 | ADM-TC-007、Phase1 09/10、catalog Use Caseの公開条件・bulk部分失敗 | web bulk全件数境界、既存画像の順序・primary詳細、1000件ページングは別の深掘り |
| ADM-R04 カテゴリ・ブランド／admin-catalog UI契約 | マスタ参照破壊。正常作成/改名/順序、重複/空欄、公開商品参照ありの無効化 | ADM-TC-002/003、admin-master-use-cases / admin-master-pages | カテゴリ51+はUse Case、すべてのWeb操作・レイアウトでは未計測 |
| ADM-R05 SKU在庫／BR/AC-ADMININV-001/002 | 在庫誤表示・履歴欠落。BVA 0,1,5,6、負値、最新/旧version、成功/失敗rollback | ADM-TC-005、Phase1 11、Cross-role在庫、admin-operations-use-cases / pages | ページネーション・全filter組合せ・タイムライン監査属性を分離 |
| ADM-R06 注文一覧／admin-ordersの画面契約 | 決済と配送の誤認。5 seed、一覧から別々の状態が判別可能か、フィルター・詳細導線 | ADM-TC-004、admin-operations-use-cases / pages | 注文状態のみで個別状態を表示した扱いにしない。終了日最終1msは静的疑義、現行の実証なし |
| ADM-R07 注文詳細／BR/AC-ADMINORD-001 | 二重配送・顧客誤案内。paid→preparing→shipped→delivered、手順飛ばし・古いversion・履歴失敗 | Phase1 11、Flow G、Cross-role配送、admin-operations-use-cases、pr219-order-review-boundaries | 「顧客スナップショット」が氏名・メールまでの固定を要求するかは未確定。画面の実顧客情報は転載しない |
| ADM-R08 レビュー／BR/AC-REVIEW-002 | 非公開レビューの露出・不整全集計。published↔hidden、deleted終端、本文・評価保持とpublic summary | ADM-TC-006、Flow J、Cross-roleレビュー、review-user-use-cases、pr219-order-review-boundaries | 管理UIの一括50/51、mixed部分失敗と一覧全filterは別追跡。管理閲覧属性の保持方針を仕様として創作しない |
| ADM-R09 ユーザー／BR/AC-ADMINUSER-001・roles-and-permissions | 誤昇格・管理不能・停止未反映。admin/operator/guest、自身/他者、最後/2名、active/suspended/withdrawn、customer rankとstaff role | Phase1 12/14、PR #219ロール・ランク・自己制限・退会・停止・絞り込み、pr219-admin-user-acceptance / review-user-use-cases | 2→1と最後の本人拒否を別扱い。境界や実装が作れない認可状態を仮定しない |
| ADM-R10 ロール横断／roles-and-permissions・state-and-scenarios | 画面と業務データの不一致。変更前後の同じ対象ID・権限下で比較 | Cross-role 4件、Flow J、レビューADM-TC-006、rankとSessionのVitest | クロスデバイス共有はローカルSUTの正式対象外 |

## 追加ケースの観測設計

| ケース | データ・操作 | 期待する一次観測 |
| --- | --- | --- |
| ADM-TC-001 | `orders-phase1-statuses`をrole別に独立初期化。1024→1023→390→320→1024。カテゴリへ | 1024で指標・注文5件・nav・現在位置。狭幅で警告と安全な退避、nav非表示。adminだけにユーザーリンク |
| ADM-TC-002 | operator、default。カテゴリ追加、空欄、重複、改名、Enterで入替、保存、状態変更と再読込 | 空欄／重複で作らない。唯一の対象に改名・順序・状態だけ反映 |
| ADM-TC-003 | admin、default。ブランドの空欄、追加、重複、改名、無効化、再読込／検索 | 一意性と反映、切替後の状態を再検索で確認 |
| ADM-TC-004 | operator、5状態seed。注文一覧を開いて一覧ヘッダと行数を取得 | 決済状態・配送状態を一覧出力で区別。詳細だけで確認できても一覧要件は未達 |
| ADM-TC-005 | operator、default SKUの 5→6→1→0、各数量で全3区分を切替、履歴表示 | 5/1は低在庫だけ、6は在庫ありだけ、0は在庫切れだけ、各数量・履歴の前後・versionが整合 |
| ADM-TC-006 | operator、hiddenレビューseed。検索条件、再公開、履歴、公開商品表示、一括非公開、公開面再確認 | 原文は維持、履歴に変更、一括結果1/0、公開面の有無が更新と対応 |
| ADM-TC-007 | admin、公開seed商品。販売終了のEscape取消、確定、再読込 | 取消で公開を保持、確定だけで販売終了、終端で公開アクションなし |

## 期待未確定・別担当に残す事項

室内目視差は仕様画像と正式スナップショットの比較が必要。UIを開けた証拠は基準画像一致、全キーボードフロー、各ブラウザ校正と別。注文一覧の正式要件と動的観測が違う場合は個別findingへ。旧製品課題の既知脆弱性再現名称を使う既存testは担当母集団外。独立レビュー依頼先は親、SUT修正・管理承認の発行も担当外。
