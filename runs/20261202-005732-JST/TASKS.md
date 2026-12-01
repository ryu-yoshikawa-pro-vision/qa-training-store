# Tasks（タスク）

## Now（現在）

- 実行順に並べる（上から順に処理）。
- [x] 1. 最新PR/head/main/CI、既存Plan/Run、workflow契約と公式仕様を調査する。
- [x] 2. Expo metadataを確認し、package/lockを互換patchへ再同期する。
- [x] 3. 既存PR検出、更新基準SHA、close/head競合、allowlistと履歴保護を実装する。
- [x] 4. 新規/既存PRで共有する依存検査・修正・検証経路を実装し、推奨package集合と実差分の一致契約を追加する。
- [x] 5. 承認済みOIDC/GitHub App publish jobで通常のPR synchronize CIを起動し、waiterの対象にする。
- [x] 6. Expo/dependency/workflow標準検証を実施し、sandbox制約による未完了を分類。PR #199への新しい依存影響がないことを確認する。
- [x] 7. 独立read-only reviewを完了し、P2 findingを修正・再レビューした。
- [ ] 8. Run/PR本文を確定・sanitizer/security scan後、対象branchへ通常commit/pushする。
- [ ] 9. 最新HEAD SHAの必須Web/Mobile CIとMaestro flowを確認する。

## 完了処理の参照先

- 基本Progressの分母・表記: `docs/reference/run-artifacts.md`
- file-changing taskの適用条件、除外、commit / push / PR / CI lifecycle、CI連動Progress: `docs/reference/codex-implementation-harness.md`
- 品質ゲートfailureのRepository固有repair policy: `docs/reference/repair-loop.md` と `.agents/skills/repair-loop/**`
- 修正後の最新PR headでの必須CI再確認: `docs/reference/codex-implementation-harness.md`
- Git branch / refspec / recoveryの詳細: `docs/reference/git-branch-safety.md`

checkbox taskの完了はfinal commit前のtracked task進捗であり、task全体の完了を意味しない。詳細契約は上記の正本へ従う。

## Discovered（発見事項）

- 2026-12-02初回frozen installは既定pnpm storeがread-onlyでregistry DNSも`EAI_AGAIN`となった。専用`<TEMP_ROOT>` storeを指定した`CI=true pnpm install --frozen-lockfile`、Expo fix、lockfile-only install、再frozen installは成功した。
- Expo remote recommendationはExpo 57 lineに`expo@~57.0.34`を要求し、依存check後は最新remote metadataで`Dependencies are up to date`。Expo Doctorはconfig schema APIへのConnectTimeoutErrorで全17チェックを完了できず、同じ失敗のbounded rerun後は追加retryを停止した。
- fingerprintのsecurity overrideはexact `0.20.16` selectorが新resolved `0.20.17`に適用されず、v10.2.6へ戻っていた。過去のRunに記録されたv11 API/Dependency Review根拠に従いselectorだけを`.20.17`へ追従し、`11.0.5`をlockでも維持した。
- GitHub公式仕様では`GITHUB_TOKEN` dispatchにActions:writeが必要だが、waiterは`event=pull_request`のみを受け付け、Web集約もPR-only Dependency Reviewを必須とするため不採用。通常PR同期を起こす既存GitHub App/OIDC経路へのpublish-only `id-token:write`追加は承認済み。
- Expo CLI 57.0.34のcheck JSONには推奨対象ごとに`packageName`/`packageType`があり、workflowはその集合をprepareとpublishの両方で、直接依存/devDependencyの変更集合と完全一致させる。`EXPO_NO_CACHE=1`と`env -i`を使用し、offline fallbackのstdout/stderr診断は拒否する。
- ローカル検証はfrozen install、remote Expo check、focused workflow contract 13/13、format、lint、typecheck、security、EAS/Native route source checks、Web/spec build、Harness verify、diff checkが成功。Expo DoctorはAPI timeout。`pnpm run verify`はunit 13/66とintegration 9/158後、localhost bind `EPERM`でrepository testsに失敗。`test:contracts`のfixture `git init`も`spawnSync git EPERM`でblocked。Web component parallel runは9 files/77 tests後worker timeout、serial runはsession不明。Native componentは2回とも同じ1 test timeoutで90/91。
- GitHub上の定期workflowはdefault branchの定義を使うため、PR上での実運用は未実行。最新PR HEADのWeb/Mobile CIをpush後に確認する。

## Blocked（ブロック中）

- ブロック時のみ記載する。現時点の権限承認待ちはない。
