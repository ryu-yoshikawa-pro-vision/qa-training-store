# Scenario Shop: Android/iOS QA 分担結果

## 判定

- **Linux上の非E2E**: ネイティブコンポーネント Jest 92/92、対象 Vitest 174/174（18ファイル）。Node SQLite実SQL、共有業務ルール、SQLite/テスト制御・CI契約等を検証した。実デバイスと同一のSQLiteドライバは使用していない。合算の製品合格率は出さない。
- **Android**: 関連画面25面の仕様・ルート・既存基準画像を静的に照合。現行ビルドの実機相当フロー、実画面の視覚証跡、Release APK作成・実APKのバンドルGuardは `BLOCKED`。画面25面すべてを実行したわけではない。
- **iOS**: Automation / Production-validation ReleaseのXcode simulator .appとメタデータ・バンドルGuard・保存成果物が `BLOCKED`。iOSの操作は要件 `AC-NATIVE-002` の正式ゲート外。
- **正式終了**: 未判定。親工程で別途確認する正式な管理計画承認、現行Android/iOSの受入証跡が欠ける。以降はケース単位で合否・未実行・環境待ちを保持する。

## スコープと基準

- Store `8791a11fcfe3618fe6984ae3a775453fdf76fa74`、Skills `ede61ead6c46850eda46f4f31059d207d6b3fa54`。開始時・終了時の製品チェックアウトは変更なし。
- 正式仕様は `docs/spec/features/native-customer.md` の `BR-NATIVE-001/002`、`AC-NATIVE-001/002`、`docs/spec/screen-catalog.md` と、各画面の割当先仕様。顧客の共有業務契約とAndroidでのプロダクト操作、iOSの正式ビルドを分離。Native管理とゲスト購入は対象外。実サービス、本番、正式製品仕様、既存テストコード、GitHub Actionsは変更・起動していない。
- `feature-analysis → spec-analysis → ui-target-analysis`: 25面は製品19・補助4・境界2。25面全てに実ルートと既存Android基準画像がある。Android対象面内の現行仕様は機能段落49と状態41。そのうち25状態はAndroid視覚必須、16状態はAndroid専用視覚証跡も必要とは規定していないが、機能上の適用除外とは扱わない。画像検証の静的成功は当該実行での撮影比較ではない。
- 旧台帳のAndroid明記は動作109＋画面横断Use Case 8。旧台帳のsource `383efc9107ef3d5f78c5659473277166c1bba2de` と現行ソースは異なる。旧候補と現行仕様段落は粒度が異なり加算・同一母集団扱いしない。正式動作カウントは現行粒度を確定した上で計算する。
- `question-analysis → test-requirements-analysis → test-architecture-design → test-management`: AndroidはKVM・API 34・Maestro 2.8.0と同SHAの2種類APKを使う。iOSはmacOS 26 / Xcode 26.4.1以上のCI定義で2種類Release simulator buildのみ。Expo exportは中間成果物の検証であり正式バイナリではない。管理計画の真正な正式承認はこの分担報告では成立させない。
- `test-analysis → test-item-analysis / test-condition-analysis → test-requirement-design → test-condition-design → test-case-design`: 誤注文・誤在庫・誤認証・本番用機能の誤同梱を優先。境界値（在庫・購入上限・固定99、セッション24h）、デシジョンテーブル（カート再検証、決済4種）、状態遷移（セッション置換、処理中・失敗・成功、再起動）を具体化。API/JSテストとOSの証拠を階層分け。
- `coverage-analysis / adversarial-review`: Nativeのreview/create flowは更新・削除の証拠ではない。商品404を汎用的404に流用しない。決済既存フローはSUCCESS/DECLINEDに偏る。画面・機能・視覚状態・ケース・実績の分母は別。独立レビューと全体Workflow gateは親担当に引き継ぐ。

## 実行と証跡

| ゲート | 結果 | 採用証拠の限界 |
|---|---|---|
| Jest 29.7.0 / Expo component | 14ファイル、92 PASS / 0 FAIL / 0 SKIP | 実Jest JSON。事前と事後のファイル集合14件完全一致。タイトル全件の事前独立照合は主張しない。jest-expoのシミュレーション。 |
| Vitest 4.1.11 / Native関連非E2E | 18ファイル、174 PASS / 0 FAIL / 0 SKIP | 実Vitest事前listと実JSONの file×suite×title 174件が完全に一致。SQLiteはNode組込み実SQLiteであってAndroid APIではない。 |
| typecheck、Native route dependencies、EAS static config | PASS | Native route dependencyは38ルートを対象とする依存検査で、正式機能25面とは別。EASはstaticのみでremote runなし。 |
| Native assets再生成、画像マニフェスト、仕様視覚メタデータ | PASS | 画像map 9件の隔離再生成が正本とbyte一致。全体視覚リファレンス94/94 / Android 25/25存在。UI撮影はなし。 |
| ローカルHermes中間バンドル (補足) | BLOCKED | Android/iOSのAutomation exportでMetro起動後にSIGKILL、各exit 1。`*.hbc`なし。終了理由の詳細は未確定。各production export・guardは上流失敗後に未実行。 |
| Android APK + Android Runtime/Maestro | BLOCKED | `/dev/kvm`・正式API 34ツールチェーン・同SHA APKがない。以前の別タスクのAPI 30ソフトエミュレータのキャッシュは版・方式・APKが異なる。公式ステップは必須KVMをチェックする。 |
| Android actual APK Bundle Guard | BLOCKED | 2種類の同SHA APKが未取得。CLIのソース検査は実APKから取得したHermes bytecodeの比較ではない。 |
| iOS正式2種ビルド、metadata、guard、artifact | BLOCKED | Linux、Xcodeなし。macOS 26へ接続されていない。iOS操作は対象外。 |

開始前・終了後のソース確認、raw SHA-256、実行条件・各exitは `NATIVE-LOCAL-RECEIPT.json`。正規化した全実assertionは `NATIVE-LOCAL-RESULTS.csv`。JestのReact test環境に `act(...)` の警告2回あり（元ログ保持、合格を無警告とは記録しない）。既定pnpm 11のlockfile不一致は固定版10.34.5を使用して解消した。tsx CLIのIPC `EPERM` 2件は別実行で `node --import tsx` から同一ファイルを起動し成功。初回の失敗と再実行の成功は別に保持した。

固定ケースの補助readback: QAスキルの `testware-execution/scripts/runner.py` で Vitest 174 件を同一条件の別runとして再検証し `runner_pass`、`collection_verified=true`、`declared_selection_matched_report=true`、開始固定174件と結果174件一致、未計画0、主プロセス・子孫終了・checkout clean。追加のfixture cleanupは不要で、provider readbackなし、正式TC判定nullのまま。詳細は `NATIVE-VITEST-OWNER-RECEIPT.json` / `NATIVE-VITEST-OWNER-RESULTS.csv`。ローカル試行と二重加算しない。

Native CI履歴のreadback:
- 対象SHAの `push` はWeb CI [50212426464](https://github.com/ryu-yoshikawa-pro-vision/qa-training-store/actions/runs/50212426464) のみ。Mobile App CIのworkflow_dispatch/pull_request同SHA照会は0件。
- PR #239の [Mobile 50211217858](https://github.com/ryu-yoshikawa-pro-vision/qa-training-store/actions/runs/50211217858) は `detect` と `verify` の2件成功、Native static/Android 2 build/Guard/Android runtime/iOSの6件スキップ。ドキュメント差分のpath gateによる正常なスキップであり、実行合格とは扱わない。
- 旧PR #235の [Mobile 49608046937](https://github.com/ryu-yoshikawa-pro-vision/qa-training-store/actions/runs/49608046937) は10/10成功。検証経路の有効性の参考だが、対象SHA受入としては別物である。

## 既存CIゲートの改善候補

### NAT-CI-01: 直下Native route変更でNativeジョブが起動しない（P1候補、静的再現あり）

`.github/workflows/native-ci.yml:54` の変更検出にある普通の Git pathspec `'app/**/*.native.tsx'` では、直下8ファイル (`index`、`cart`、`login`、`signup`、`search`、`guide`、`forbidden`、`+not-found`) が一致しない。同SHAで `git ls-files -- 'app/**/*.native.tsx'` の直下件数は0、対照の `git ls-files -- ':(glob)app/**/*.native.tsx'` は8。ほかの対象ファイルを変えない直下route修正だけの場合、Native必須ゲートの起動対象から漏れる。現行docs-only PRのスキップ理由とは別。

修正案はWorkflow別スコープで、明示glob指定または直下と下層を列挙する。回帰は「直下のみ」「下層のみ」「docsのみ」でNative判定を確認し、変更検出の契約テストに実Git差分を追加する。今回のCI定義・製品は変更しない。

### NAT-CI-02: iOS Guardが検索不能と「問題なし」を区別しない（P2候補、条件の確認あり）

`.github/workflows/native-ios-ci.yml:241-248` のProduction guardは `if grep …; then exit 1; fi`。検索不能時のgrep戻り値2が条件式の偽として扱われ、独立した一般のシェル確認では全体の終了値0になった。実際の現行アプリに検索不能や禁止マーカーがあるとは未確認。別スコープで検索結果0/1/2+を区別しエラーをFAIL化し、可能ならAndroidと同じく実成果物中のHermes検査とAutomationの正対照を組み込む。

## 評価・回帰・ナレッジ引継ぎ

- `test-execution / testware-execution → test-reporting → test-evaluation`: 実結果保持、実行時刻とSHAを固定、形式が違うケースのPASSを合算しない。正式終了ゲートの算入は管理計画の正式承認と環境のowner確認後。ホストテスト終了済み・ソース前後clean。専用checkout、raw、既知のcacheは保存した。端末/外部共有状態は触っていない。Gitのcleanだけでignoredファイルの消去完了とは主張しない。
- `defect-management / regression-testing / qa-knowledge`: 次回はまずCI検出漏れを承認境界に従って分離し、正式Native CIを同SHAまたは製品入力同一性が証明された別SHAで実行、各APK/.appと各flowのJUnit/ログの相関を確認。続いて既存にない運用面（登録/プロフィール/配送先/補助画面/境界、固定上限99、3決済失敗、再開・状態競合、レビュー編集/削除）を追加実行する。再利用候補は個別ケースとCI見逃し条件で、正式な知識エントリへの昇格は独立レビュー・対象版の再確認後。障害/不足と正式要件の変更を混同しない。
- `NATIVE-DETAIL-CASES.md` は優先差分のケース集、`NATIVE-AUTHORITY-FROZEN.json` / `NATIVE-ANDROID-TRACE.csv` は現行仕様の抽出とOS判定の追跡、`NATIVE-SCOPE-FROZEN.json` は開始時スコープと旧候補との相関。GitHubへの外部Issue、公開、生ログの共有は行っていない。
