# ネイティブ QA 詳細ケース（優先リスク差分）

## 前提

Store `8791a11fcfe3618fe6984ae3a775453fdf76fa74` / qa-workflow-skills `ede61ead6c46850eda46f4f31059d207d6b3fa54`。実行環境は Android API 34、Maestro 2.8.0、自動化向け Release APK、合成 Seed データ。アプリデータと時刻は各ケース前に固定し、他ケースの注文・在庫やテスト結果と混ぜない。Test-control は隔離自動化ビルドの既存許可用途に限る。セッション、カート、在庫、注文状態は標準 UI の観測と、許可されたテストハーネスまたは SQLite 側の検証を識別して記録する。実行対象は同じ Store SHA、アプリビルド種別・APK SHA-256・OS・Locale・Seed・実行時刻・flow/ケース ID を記録する。

Android 実機相当の下記ケース群は現時点で `BLOCKED`（指定 Emulator、同 SHA APK、Maestro 実行証拠なし）。コンポーネントや Node SQLite の結果は併記し、ここを PASS に変更しない。Web 共有仕様の実行結果で Native 実行を代替しない。

| ID | 仕様・観点 | 前提・操作 | 観測可能な期待結果 | 既存の部分対応候補 |
|---|---|---|---|---|
| NAT-D-01 | AC-CART-001・BVA：在庫上限 | 通常の購入上限・99 より低い在庫 3 の対象を用意。2→3→4 の順で増量を試す | 2/3 は受理。4 は不許可、数量 3・合計・バッジ維持。補正や二重増加なし | native-low-stock |
| NAT-D-02 | AC-CART-001・BVA：購入上限 | 在庫・99 より低い購入上限 5 の対象。4→5→6 の順で試す | 4/5 は受理。6 は不許可、明細と総額を維持 | native-purchase-limit |
| NAT-D-03 | AC-CART-001・BVA：固定上限 | 在庫と SKU 購入上限がいずれも 99 超の合成対象を固定。98→99→100。別ケースで 1→0 | 98/99 受理、100 指定不可。1→0 で明細削除、合計・バッジも更新。高い上限の正準 Seed 提供可否は要確認 | 既存 3/5 では代替不可 |
| NAT-D-04 | AC-CART-002・統合/状態 | ゲスト・対象顧客に同じ SKU と別 SKU を用意し、顧客として通常ログイン。上限内と上限超過を別 Reset | SKU ごとに正しい合計、超過分は除外理由あり、既存会員分維持。ゲストカートは abandoned、再ログインで二重統合なし | native-purchase は単純統合のみ |
| NAT-D-05 | AC-CART-003・DT | 有効/価格変更/在庫切れ/公開停止/ランク不足を 1 条件ずつ別 Reset。カート表示/手続き開始を比較。価格変更は明示承諾後も確認 | 各理由と導線が対応、購入不可条件で進行・副作用なし。承諾済み価格は更新後合計と一致。ブロッカーが残る限り進行不可 | Component/Node SQLite を別に照合 |
| NAT-D-06 | AC-CHECKOUT-001・直接入力 | 既存配送先を控え、異なる有効住所を住所2行目付きで直接入力して進行、前画面へ戻る。注文後も表示・住所一覧を確認 | 住所の入力、確認、注文スナップショット一致。戻っても復元。登録済み一覧には直接入力住所を追加しない | native-purchase |
| NAT-D-07 | AC-CHECKOUT-001・認証/再開 | 同一顧客・同一カート版で住所保存、アプリ停止/起動、同じ導線から復帰 | セッション再開案内、保存済み配送先を Native 入力欄へ正確に復元。別の既定住所に変えない | native-session-checkout-restart |
| NAT-D-08 | AC-CHECKOUT-001・24h BVA | 固定時計で保存した同一セッション。期限の直前と到達後、別々に再進入 | 直前は同じセッション・住所を保持。期限到達後は新規/置換案内、住所・支払未設定、旧セッションからの通常の再表示/進行不可 | Node SQLite の期限テストを別計上 |
| NAT-D-09 | AC-CHECKOUT-001・カート版 | 住所と失敗コード保存後、正規カート操作で版を更新し、再び購入手続きへ | 新セッションになり住所・決済が未設定。破棄した版で保存/注文しない | Native component 種別を別計上 |
| NAT-D-10 | AC-CHECKOUT-001・保存障害 | 許可されたテスト接続のストレージ読み取り失敗と書込み失敗を別々に観測。OS上の注入機構が未承認なら component を補助にし、OS ケースを保留 | 読取失敗は新セッションを作らずエラー。保存失敗は次画面へ進まずエラー | native-purchase-screens |
| NAT-D-11A〜D | AC-CHECKOUT-003・支払選択 EP | SUCCESS／DECLINED／INSUFFICIENT／AUTH-FAILED を 1 ケースずつ選択・保存して確認へ進み、支払へ戻る。未選択新規を対照にする | 選択したコードが確認と戻り画面で一致。新規だけ SUCCESS 初期化。選択保存時点で注文・決済・在庫変更なし | native-purchase, native-payment-retry は 2 コードのみ |
| NAT-D-12 | AC-CHECKOUT-001/003・決済保存前提 | 住所未完了・保存エラー・古いカート版を別セットで用意し、決済画面への通常の進行を試す | 決済保存/確認画面遷移なし。選択値、セッション版、注文、在庫の副作用なし | Native component/Node SQLite |
| NAT-D-13A/B | AC-CHECKOUT-002・再検証 | 確認を開く前と、正常表示された確認からの確定直前のそれぞれで、承認済みテストデータ手段により価格/カート版を変更 | どちらもカート確認へ誘導。不一致原因と再取得導線が表示され、注文・決済・在庫更新なし | component 表示と最終 backend の確認は別 |
| NAT-D-14A/B/C | AC-CHECKOUT-003・決済失敗 EP | DECLINED／INSUFFICIENT／AUTH-FAILED で購入を 1 回ずつ確定。結果画面と注文履歴・在庫を見る | 不成功として観測され、支払済みにならず在庫減なし。再試行は仕様どおり、同一注文との相関を保持 | native-payment-retry の DECLINED 部分 |
| NAT-D-15 | AC-CHECKOUT-003・処理中の再入 | 遅延決済で確定し、処理中に操作可否、アプリ再起動、注文詳細への復帰を確認 | 処理中に重複再試行・キャンセルなし。同一注文に収束。成功時は一度だけ在庫減 | native-purchase/retry は処理中表示のみを部分観測 |
| NAT-D-16 | AC-CHECKOUT-003・注文直前在庫 | 確認後に許可済みの合成データ条件で必要在庫が不足する状態を作り、処理を進める | 支払済み/在庫の一部減算なし、仕様上のエラーとカート回復導線 | Node SQLite 検証は OS 受入と別 |
| NAT-D-17 | AC-NATIVE-001・SQLite/KV | ゲストカート変更、ログイン、住所保存を段階的に行い、毎回アプリを停止/起動。最後に Reset | 正規状態が再起動に耐える。初期化後は既存データが残らず、ユーザーとセッションが混線しない | native-restart-persistence, native-session-checkout-restart, native-reset-dirty-state |
| NAT-D-18 | AC-REVIEW-001/002・状態 | 自分の配送完了/配送前の明細を別々に開く。適格明細の保存、編集、削除、削除後の表示を確認 | 配送完了の適格明細だけ操作でき、保存・編集・削除と公開集計が一致。削除済みの再投稿導線なし | native-review は登録のみ |
| NAT-D-19 | AC-NATIVE-002・ビルド種別 | 同 SHA の Automation/Production-validation APK を別途起動し、許可されたテスト専用導線の有無を別々に確認 | Automationだけテスト導線があり、Production-validationに導線・マーカー・モジュールがない。実 APK guard と実起動結果を別集計 | native-test-control, native-production-validation |
| NAT-D-20 | AC-NATIVE-002・iOS正式基準 | 固定 Xcode で両 Release simulator .app を生成し、artifact・metadata・本番側guardを検証 | 両種のメタデータと成果物で区別可能、Production-validation に禁止マーカーなし。iOS操作保証は範囲外 | Native iOS CI |
