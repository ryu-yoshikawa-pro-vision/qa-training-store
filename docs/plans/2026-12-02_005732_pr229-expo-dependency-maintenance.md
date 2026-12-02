# PR #229 Expo依存再同期・自動更新workflow改善計画

## 0. 依頼概要

- 依頼内容: PR #229のExpo SDK推奨依存不一致を解消し、Expo依存更新workflowがOPENの同一リポジトリPRを安全に最新化できるよう改善する。
- 背景: 現在のMobile App CIはExpo Doctorで`expo@57.0.33`と推奨範囲`~57.0.34`の不一致により失敗している。自動更新workflowはprefix一致のPRを見つけると重複PR防止のため更新処理自体をskipする。
- 期待成果: 依存再同期、既存PR更新経路、変更差分allowlist、CI起動経路を同じPR #229で実装・検証し、PRとRunへ証跡を残す。

## 1. ゴール / 完了条件

- ゴール: 作業時点のExpo SDK 57推奨依存を適用し、PR #229のworkflowと契約テストを再発防止に対応させる。
- 完了条件（DoD）:
  - Expo公式metadataを使う`expo install --check`、Expo Doctor、package/lock検査で推奨不一致が解消している。
  - Expo SDKおよびReact Nativeのmajor.minor、`expo-constants` override、既存security overrideが維持される。
  - OPENな正規の同一repository Expo更新PRがある場合も、そのPRのHEADを基準に依存確認・更新を行い、手動追加ファイルと履歴を保護する。
  - 候補PRの曖昧さ、対象PRのclose/HEAD変更、認証・push・検証失敗はfail-closedとなる。
  - 新規PR/既存PRどちらの経路でも、変更なしならcommit/push/dispatchを行わず、不一致がある場合はPRブランチへ追加commitをfast-forward pushする。
  - 更新後、同一のPR head SHAに対するWeb CIとMobile App CIが実際に起動し、必須結果とMaestro flowを確認する。
  - 必要な契約テスト、標準品質検証、独立read-only reviewを完了する。
  - 変更と検証、PR #199 handoff、未実施事項をPR本文とRunへ記録し、PRはOPENのままにする。

## 2. 現状理解と前提

- 現状理解:
  - PR #229はOPEN、baseは`main`、headは`automation/expo-compatible-dependencies-45207126924-1`、head SHAは`6800fabcf5bde6f66ce4e984cabe10036540c52b`。`origin/main`は`40c643491aa0b1b7d228cc6aa87c2865eb1d3776`。
  - 現headのWeb CI run `45954847288`はSUCCESS、Mobile App CI run `45954847414`はExpo Doctorの1件不一致でFAILURE。Android/iOS build、Runtime/Maestro、Bundle Guardは成功している。
  - `expo-dependency-maintenance.yml`は最初にmainをcheckoutし、同じbranch prefixのPRがあるとinstallからPR更新まで全stepをskipする。契約テストはこの挙動を現状契約として固定している。
  - `main-protection` rulesetはdefault branchだけに適用し、required check `validate`、linear history、non-fast-forward/delete禁止、squash-onlyを設定する。対象の自動更新branchはこのruleset対象外。Repository実装HarnessはPR file-changing taskの受入CIとしてWeb CIとMobile App CIを要求する。
  - Expo CLIの公式実装では推奨metadataはremote `https://api.expo.dev/v2/versions/latest`とSDK内蔵mapを組み合わせる。`expo install --check`のnonzeroは依存不一致とmetadata/実行障害の安定した識別を提供しない。offline fallbackがあるため、警告を伴うローカルPASSはremote推奨取得の証拠と分ける。
  - Expo CLI 57.0.34の`--check --json`は不一致ごとに`packageName`と`packageType`を含む構造化JSONを返す。一方、remote metadata取得失敗時にCLIがofflineへ切り替えてbundled metadataで有効なJSONを返す経路もある。JSON形状だけではremote利用を証明できないため、`EXPO_NO_CACHE=1`、offline環境変数を継承しない`env -i`、stdout全体のJSON parse、stderr診断拒否でfail-closedにする。
  - GitHub公式仕様ではGITHUB_TOKENによるpushは通常PR CIを起動しない。`workflow_dispatch`はrequired CI waiterの`pull_request` event条件とPR専用Dependency Reviewを満たさないため使わず、既存OIDC/GitHub App token経路でPR branchへ通常pushし、`synchronize`を起動する。
  - 2026-12-02作業時点でExpo推奨は`expo@57.0.34`。`@expo/fingerprint@0.20.17`は`minimatch@^10.2.6`を宣言するが、既存の狭いsecurity overrideは過去にfingerprintが使うv11 APIとDependency Review対応のため導入されている。override selectorは正確なfingerprint patchに追従させ、値`11.0.5`を維持する。
- 前提:
  - Expoの互換バージョン取得失敗を依存最新の証拠に扱わない。
  - 同じrepository、`main` base、automation prefix、許可された作成者を持つ単一PRだけを更新対象とする。複数候補は停止する。
  - 更新は対象PRの現在HEADへ追加し、履歴を書き換えない。
  - 変更後workflowはmain反映まで定期実行に使われないため、PR上の契約検証とmain反映後の運用検証を分ける。
  - `expo install --check --json`は`exit 0 + upToDate:true`ならcompatible、`exit 1 + valid upToDate:false JSON`ならmismatchとする。他の終了・JSON形式は環境/metadata障害として停止する。
  - `pnpm dlx expo-doctor@1.17.6`のローカル実行はExpo APIのconfig schema timeoutで全チェックを確認できていない。これをPASS扱いせず、最終の最新HEAD Mobile CIで結果を確認する。
- 対象外:
  - mainへの直接反映、PR #229/#199のmergeまたはclose、branch削除、force push。
  - Expo/RNのmajor.minor更新、SUT製品コード変更、CI必須条件の緩和、PATの作成要求・保存。
  - NDK/Gradle/Java/repository/retry/cache設定変更。

## 3. 質問 / 曖昧性

- 必ず質問する不透明点: なし。publish専用jobへの`id-token: write`追加と既存OIDC/GitHub App token exchange利用はユーザーが承認済み。
- 仮定してよい細部: branch更新は既存branchへ追加commitのみ。既存PRのmain統合や差分全体ではなく、今回の依存更新によるworking-tree差分だけにallowlistを適用する。
- 未回答の重要質問: なし。ユーザーは`id-token: write`を使った既存GitHub App経路を明示承認。別途承認された`actions: write`案はCI waiterが`workflow_dispatch`を受理しないため採用せず、App tokenによる通常のPR branch pushで`synchronize`を起動する。PATは使わない。

## 4. 影響範囲

- 影響範囲: Expo依存lock、GitHub Actions maintenance / Web / Mobile workflow、依存更新契約テスト、PR本文、Run Artifact。
- 確認対象ファイル: `package.json`、`pnpm-lock.yaml`、`.github/workflows/expo-dependency-maintenance.yml`、`.github/workflows/ci.yml`、`.github/workflows/native-ci.yml`、`.github/workflows/native-android-build.yml`、`.github/workflows/native-ios-ci.yml`、`.github/workflows/security-dependency-fallback.yml`、`tests/contracts/expo-dependency-maintenance-workflow.test.ts`、Expo/依存関連contract、PR #229/199本文と既存Plan/Run。

## 5. 変更方針

- 変更方針: 作業時点のPR/main/CI、Expo remote recommendationと既存契約を確定した。依存をExpo 57.0.34へ再同期し、fingerprint security overrideのexact selectorも新しいresolved patchへ追従した。更新候補をfail-closedで選び、依存処理を新規PR/既存PRで共有する。CIは承認済みOIDC GitHub App tokenで通常のPR eventを起動する。
- 実行タスク:
  - [x] 1. PR #229/Issue/main/CI/branch保護・既存Plan/Runと関連workflow/contractを確認する。
  - [x] 2. frozen install、Expo install check、Expo Doctorで公式推奨を確認し、必要な互換依存のみ再同期する（Doctorのローカル全checkはExpo API timeoutで未完了、最新PR CIを確認する）。
  - [x] 3. 既存PRの一意な検出、信頼境界、PR HEAD checkout、再確認/競合時停止、差分allowlistを設計・実装する。
  - [x] 4. 依存確認・修復・override同期・lock更新・検証を新規/既存PR経路で共通化する。
  - [x] 5. CI自動起動に必要な権限判断後、最新PR headを対象に必須Web/Mobile workflowを起動できるよう実装する。
  - [x] 6. Expo maintenance workflow契約を正常系・異常系・安全性要件に合わせて更新する。
  - [x] 7. PR #199のexpo-router、配布素材、NOTICE、bundle、受入Planへの今回の差分影響を確認する。
  - [x] 8. 関連標準ゲートを実行し、独立read-only reviewのP2を修正して再検証する。sandbox制約による未実行・失敗は実行記録に区別して残す。
  - [x] 9. Run ArtifactとPR本文を確定し、sanitizer/security scanを通す。
  - [ ] 10. 対象branch/PR/head確認後に通常commit/pushし、同一最新SHAのWeb/Mobile CIと必須Maestro flowを確認する。

## 6. 検証方法

- 検証計画: `pnpm install --frozen-lockfile`、remote metadata確認付き`pnpm exec expo install --check`、`pnpm dlx expo-doctor@1.17.6`、互換依存の前後major.minor/override/lockチェック、focused Expo workflow contract、workflow YAML検証、format/Markdown/text/security/diff、関連標準test/build/verifyを実行する。GitHub CIは最新PR head SHAを固定し、Web CIとMobile App CIの全必須ジョブ、Maestro flow内の成功を確認する。
- 成功判定: install checkがremote推奨を利用した上でPASSし、Doctorが全チェックPASS。契約テストがPR検出、共有更新処理、no-op、異常系、競合とtoken CI起動制約を検証する。新旧のPR更新経路が手動ファイルを維持し、CI成功が最新head SHAに付いている。

## 7. リスクと未解決論点

- リスク: Expo metadataが取得できずlocal fallbackだけでgreenになる可能性。候補PRを誤選択する可能性。更新後pushで他commitを失う可能性。GitHub AppのOIDC token exchange routeで認証/permission failureが起きる可能性。main上のworkflowがPR取り込み前は更新されない。現在のローカルsandboxではlocalhost bindと一時fixtureへの`git init`が拒否され、Vitest worker sessionの一部が完了状態を返さない。
- 対策: `EXPO_NO_CACHE=1`とstrict JSON/stderr検査でremote fallback診断を拒否し、推奨依存集合と直接依存変更集合を完全一致させる。候補は唯一かつ同一repoであることとSHAを確認、push前にOPEN状態と開始HEADを再確認しnon-fast-forwardを失敗として扱う。publish jobだけにOIDC token取得権限を付与する。sandbox依存テストはGitHub CIで同じHEADを確認し、定期実行はmain反映後の別確認として扱う。
- 未解決事項: ローカルExpo Doctor全check、sandboxが拒否するrepository/component tests、serial Web componentの結果、PR #229最新HEADのWeb/Mobile CI、Maestro flow、main default-branch上の定期workflow実行。

## 8. 成果物

- 変更ファイル: `package.json`、`pnpm-lock.yaml`、Expo maintenance workflow、必要なWeb/Mobile workflow、Expo workflow契約テスト、今回の保存Plan/Run、必要に応じPR #229本文。
- 付随ドキュメント: `runs/20261202-005732-JST/PLAN.md`、`TASKS.md`、append-only `REPORT.md`。

## 9. 備考

- 2026-11-24のPlan/RunはAndroid CI調査の歴史として保持し、今回の依存不一致認識を上書きしない。
- GitHub公式資料: [GITHUB_TOKENによるworkflow trigger](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)、[workflow dispatch API permission](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event)。Expo公式資料: [Expo CLI version validation](https://docs.expo.dev/more/expo-cli/#version-validation)、[package.json Expo設定](https://docs.expo.dev/versions/latest/config/package-json/)。

## 10. 実行結果追記（2026-12-02）

- 依存修正とExpo maintenance workflow改善を実装し、PR #229 branchへ通常pushした。最新HEADは `3a72fa0fd4621ac1a8f6d47e69b2fa866cc8dcd6`。
- 初回push後のWeb CI `46735593720` は既存security workflow contractがrepo内`id-token: write`を1件に固定していたためFAILURE。contractを「security workflow内1件」と「許可されたOIDC workflow全件」に修正した。
- 最新HEADのWeb CI `46738640094` はSUCCESS。Mobile App CI `46738640496` は、Expo Doctorを含むNative Static、Android Automation/Production-validation Build、Production Bundle Guard、Android Runtime/MaestroがSUCCESS。必須Maestro flowも実行・成功した。
- 同Mobile runのiOS Automation Build `142977901541` とiOS Production-validation Build `142977901575` は20:59:12Zにcancelled、runner未割当（runner_id=0）、stepなし、job logsなし。iOS verifyと`native-ci / verify`はabandoned buildによりFAILURE。20:00–22:00Zのrun一覧で競合runは見つからず、cancel actor/reasonを特定できない。旧head runのiOS build cancellationは新head run開始時と一致するが、最新runで15分後に起きたcancelを既存concurrency設定に結び付ける証拠はないため、iOS workflow変更は行わない。
- キャンセル済みiOS buildの対象job rerunを自動レビューが拒否した。提示理由は、原因不明cancelへのrerunは根拠のないretryに該当し、OIDC承認はActions rerunを認めない、というもの。拒否を別経路のCI起動で迂回しない。ユーザー判断まで最新CIのiOS受入は未完了。
- 独立read-only reviewは最終差分でactionable findingなし。ローカルExpo DoctorはExpo config schema API timeout。`pnpm run verify`のlocalhost bindとcontract fixtureのgit initはsandbox `EPERM`、Web/Native component testsにworker timeoutが残り、成功扱いにしない。
- PR #199への今回の新しい影響なし（`expo-router 57.0.32`未変更）。PR #199・main・branch保護設定は未変更。定期workflowの実運用はdefault branchへ反映後にのみ確認可能。
- 関連公式仕様: [再利用workflowのconcurrency注意](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations)、[workflow/job concurrency](https://docs.github.com/en/actions/concepts/workflows-and-actions/concurrency)。

## 11. iOS rerunと最新HEAD受入状況の追記（2026-12-02）

- 直前の追記時点ではiOS build jobsがrunner割当て前にcancelledとなり、Mobile App CI集約がFAILUREだった。その後、ユーザーの明示指示を受けて対象SHA `3a72fa0fd4621ac1a8f6d47e69b2fa866cc8dcd6`のcancelled jobsを限定再実行した。
- iOS Automation Buildはattempt 2でSUCCESS（job `143096257766`）、iOS Production-validation Buildはattempt 3でSUCCESS（job `143113509836`）。iOS Native CI Verify（`143131903272`）と`native-ci / verify`（`143131949756`）もSUCCESS。Mobile App CI [run 46738640496](https://github.com/ryu-yoshikawa-pro-vision/qa-training-store/actions/runs/46738640496)のattempt 3は同じhead SHAでSUCCESSとなった。
- Web CI [run 46738640094](https://github.com/ryu-yoshikawa-pro-vision/qa-training-store/actions/runs/46738640094)はSUCCESS。Mobile runではExpo Doctor 17/17、Android builds、Production Bundle Guard、Android Runtime / Maestroが成功し、必須Maestro flow 17件も実行・成功している。
- 初回cancelのactor/reasonは引き続き特定できない。rerunが成功し、同じcancelは再現しなかったため、iOS concurrencyやrunner設定を憶測で変更しない。
- 以上はSHA `3a72fa0...`の証拠である。Run/Planの最終記録をPR branchへ通常追加commit/pushすると別のhead SHAになるため、その新HEADのWeb/Mobile必須CIとMaestroを別途確認する。default branch上での定期workflow実行もmain反映後の確認事項として残す。
