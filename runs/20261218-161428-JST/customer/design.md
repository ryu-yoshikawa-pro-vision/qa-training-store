# 顧客Web QA：設計、方式、実行との対応

## 同一性と境界

- Scenario Shop main: `8791a11fcfe3618fe6984ae3a775453fdf76fa74`。QA Workflow Skills: `ede61ead6c46850eda46f4f31059d207d6b3fa54`。
- 現行の25画面＝顧客19＋補助4＋境界2。正式説明箇条49、正本の画面状態41。旧機能台帳の117一次動作（画面109＋独立Use Case 8）と旧状態16は出自が異なるため、件数を足さない。対象ロールは仕様ごとにguest/customer/staffの通常公開閲覧または通常アクセス拒否。管理画面の合否は別担当の台帳。Guest checkout、現実決済、配送、顧客データは対象外。
- [実行前の顧客スコープ](customer-scope-frozen.json) はランタイム前に固定した仕様からの母集団。旧expectedは流用していない。特にCheckoutの復元・置換・支払方法の期待は現行の正式仕様へ置換。画面到達、表示、次アクション、内部の整合性、正式視覚比較は分けて判定する。
- Web はデスクトップとモバイル幅。Mobile ChromiumのViewport/TouchはモバイルWebであり、Nativeとみなさない。正式視覚リファレンスとの比較とアクセシビリティ代表実行は別。レビューの公開/非公開の横断影響は顧客観測とAdmin管理を重複集計しない。

## 要求→方式→設計→実装／実行

| 要求 | テスト技法・観点 | 既存証拠候補と追加テストID |
| --- | --- | --- |
| BR/AC-STOREFRONT-001〜003 | 公開×ロール×ランクの決定表。検索語・ファセット・ページ・時刻境界。SKU選択と在庫切れは閲覧可否から分離 | phase1 01、Anchor 3種、Flow E、PR219商品一覧empty/loading/error、repository storefront。すべての視認可能商品集合・ランキング・ソートは別根拠が必要 |
| BR/AC-AUTH-001〜002 | active/suspended/withdrawn、guest/customer/operator/admin、登録正常・入力不足・重複・セッション離脱 | phase1 03/13、PR219の役割別通常アクセス、auth-account。TC-WEB-SIGNUP-N/V |
| BR/AC-CART-001〜003 | 在庫、SKU固有上限、99の独立条件でBVA。98/99/100、拒否前後不変。統合・再計算・受諾の決定表 | phase1 02/03/06、Flow B、cart integration/repository、TC-WEB-CART-99-DATA / TC-WEB-CART-99-UI |
| AC-CHECKOUT-001 | 再開/期限/カート置換の状態遷移。保存住所あり・完全一致・変更・削除。置換時未設定 | Flow CとPR219再ログイン（通知scopeのみ）、TC-WEB-ADDRESS-RESUME/EDIT/DELETE、TC-WEB-CHECKOUT-24H |
| AC-CHECKOUT-002 | 未完了の住所、4決済コード、確認読込/確定時に古いCart/価格/Versionだけ変更。購入確定なしと戻り先 | PR219 staleness 3（読込と安全復帰が別Oracle）、checkout-order use case/checkout-boundaries、TC-WEB-PAY-{SUCCESS,DECLINED,INSUFFICIENT,AUTH-FAILED}、TC-WEB-CHECKOUT-BEGIN-CONFLICT |
| AC-CHECKOUT-003 | 成功/拒否3種/処理中復帰/最終在庫不足の決定表。失敗時に対象在庫、注文と支払状態の整合性 | phase1 04/05/07、Flow I、TC-WEB-PAY-FAIL-{DECLINED,INSUFFICIENT,AUTH-FAILED}。UIの失敗通知だけではDB整合性全体の合格にはしない |
| BR/AC-ORDER-001〜002 | 既存注文スナップショット保持、一覧の支払/配送状態、空と失敗の区別、詳細へ。配送遷移そのものは管理担当から受領 | phase1 07、Flow G/J、PR219のorder/review integration、TC-WEB-ORDERS-EMPTY、TC-WEB-ORDER-STATES |
| BR/AC-REVIEW-001〜002 | 本人の配達完了明細×未投稿/公開/非公開/削除。商品集計に含む状態と編集可否を分離 | phase1 08、Flow D/J、cross role、review unit/integration/component。公開から削除までの動的分岐を一つの成功に集約しない |
| 補助、境界、共通UI | 利用規約・プライバシー・模擬取引本文と戻り、Not FoundとForbiddenを区別、キーボード操作と320px | Flow E/H、phase1 15/16、mobile boundary、a11y、TC-WEB-INFO-{terms,privacy,commerce} |

## 実行条件

- Playwright 1.62.0（凍結lock）、対応する公式Chrome for Testing 151.0.7922.34（Google公式アーカイブ、SHA-256 `3cfc2bd00d1bafcf8a68dc74c9c92bb7150ddc8d26ade948a776316e1cec4f14`）。標準配布ドメインはHTTP403だったため同版別公式配布を使用。FFmpeg 1011。ローカル専用起動と同一利用の証拠は各run結果に添付。
- runner設定上のGlobal Setup/Dependency/managed webServer/Global Teardownはなし。既存fixture が試験ごとの新規Browser Contextから明示シードを実施、runnerがContextを終了。外側準備は固定版ビルド検証・loopbackサーバー単独所有。cleanupでは対象プロセス終了とorigin停止を確認。production URL変数を使わず、0再試行、1 worker、raw JSON。実験レポート・動画・トレースと絶対環境pathは共有しない。
- 同一ラン内の実行前収集はDesktop 30 / Mobile 18 / Cross-role 23。除外は管理担当側等の他scope。ケース出現回数とbusiness obligationカバレッジは別。詳細は [初回結果](customer-initial-run-results.json)と[固定SHAでの第1波結果](execution-wave1-receipt.json) とrawのSHA-256に分離。
- Vitest非E2Eはunit / integration / repository / componentを独立報告。メモリfake-indexedDBは実ブラウザの代替ではない。Node 24.24.0、pnpm 10.34.5、Vitest 4.1.11。初回99ケースの内部エラー型の正誤は仕様外（再実行で数量上限と変更なしを確認）。
- browser crashed、起動時origin遷移中断、検証環境の欠落は製品FAILでなくBLOCKED。仕様に含まれない文言やselectorの問題は先にTestwareを修復し、元結果を残す。計画承認や開発者による製品修復完了は本担当の判定に混同しない。
