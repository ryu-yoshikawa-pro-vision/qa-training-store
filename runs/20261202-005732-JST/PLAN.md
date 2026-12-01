# Plan（計画）

## Objective（目的）

- 作業時点のExpo SDK推奨依存をPR #229へ反映し、同一repoのOPENなExpo依存更新PRを安全に更新して、更新後の正しいheadで必須CIを起動・確認できるようにする。

## Scope（対象範囲）

- In: PR #229の依存とlockfile、Expo dependency maintenance / Web / Mobile workflows、契約テスト、Run Artifact、PR本文。
- Out: mainへの直接push、merge/close、PR #199変更、Expo/RN major.minor更新、製品SUT変更、CI弱体化、PAT、force push。

## Assumptions（仮定）

- 作業開始時のPR #229はOPEN、head SHA `6800fabcf5bde6f66ce4e984cabe10036540c52b`。Expo remote recommendationはExpo SDK 57 lineに`expo@~57.0.34`を要求し、依存はその時点で57.0.33だった。既存workflowはprefix候補があると全依存処理をskip。
- Expo CLI `--json`はmetadata解決後にstructured `upToDate` resultを出す。network/metadata障害は有効なmismatch JSONと識別できず、CLIにはlocal fallbackもあるためfallback警告はfail-closedにする。
- GITHUB_TOKEN pushでは通常PR synchronize CIは自動起動しない。workflow_dispatchはrequired CI waiterのPR event条件とPR-only Dependency Reviewを満たさない。ユーザーはpublish専用jobへの`id-token:write`と既存OIDC/GitHub App token exchange経路を承認したため、通常のApp token pushでPR synchronizeを起こす。
- 現行Expo lockで`@expo/fingerprint@0.20.17`は`minimatch@^10.2.6`を宣言する。repoの既存security/Dependency Review overrideはfingerprint edgeだけをv11.0.5に限定し、過去Runにv11 API使用を記録している。exact selectorは新fingerprint patchへ追従し、値は維持する。
- ローカル`pnpm dlx expo-doctor@1.17.6`はExpo API config schema fetchのConnectTimeoutErrorで全checkを完了できない。local DoctorはPASSでない。latest PR SHAのMobile CIを別に確認する。
- `main-protection` rulesetはdefault branchのみ、required checkは`validate`。default-only rulesetのためautomation head branchへのfast-forward pushを直接保護しない。Repository Harness上のfile-changing acceptance CIはWeb CIとMobile App CI。

## Questions / Ambiguity（質問・曖昧性）

- 必ず質問する不透明点: なし。既存OIDC/GitHub App token routeのpublish-only `id-token: write`追加をユーザーが承認。
- 仮定してよい細部: 変更は既存branchの追加commit。allowlistは今回のworking-tree deltaのみ。
- 未回答の重要質問: なし。user-approved `id-token:write` publisherを使い、Actions:write / workflow_dispatch CI起動は不採用。

## Hypotheses（仮説）

- H1: PR #229で観測したExpo推奨情報が成功後に更新され、同じSDK line内のpatch driftがDoctor failureを起こした。
- H2: duplicate detectionとupdate suppressionが結合しているため、既存OPEN PRでは推奨情報の再確認も実行されない。

## Research Plan（調査計画）

- Round 1 Query: PR/head/main/CI、Expo公式metadataとCLI実装、workflow/test/security/trigger、issue/PR #199の最新状態を確認する。
- Round 2 Query: 依存再同期、既存PR候補の一意性とSHA競合条件、更新後CI起動をcontractで検証する。
- Exit Criteria:
  - 主要仮説ごとに支持/反証の根拠がある
  - 未解決論点に次アクションがある

## Approach（進め方）

- 保存Planの後にExpoを57.0.34へ同期し、既存fingerprint security override selectorを0.20.17へ追従した。共有更新処理とfail-closed PR選択を実装し、承認済みpublish-only OIDC/App token経路でPR eventを起動する。
- コントラクトと標準ゲート、独立read-only reviewを経て、既存PR branchへ通常commit/pushし最新SHAのCIを確認する。

## Definition of Done（完了条件）

- Expo checkとDoctor PASS、PR no/yes × mismatch/no mismatchの動作、手動差分と履歴保護、CI launchの実際の最新head run、標準検証・レビュー・PR本文記録が完了する。

## Risks / Unknowns（リスク・未知点）

- metadata fallback、PR誤選択/複数候補、PR更新中のHEAD競合、Actions permission不足、main反映前の定期workflow制約をfail-closedで扱う。

## Thinking Log（判断記録）

- 2026-12-02: 既存2026-11-24 Runは過去Android CI調査として保持し、本作業は新規Runへ分離した。
- 2026-12-02: PR #229 head/CIと公式GitHub/Expo仕様を確認。current workflowのduplicate PRは依存更新自体をskipする。
