# Scenario Shop 購入業務の全工程QA

## 結果

- 先行Runの7件を結果として流用せず、設計後に既存7件と補助境界2件を実行し、実Chromium **9/9合格、再試行なし**。非E2Eは対象2ファイルの全 **33/33合格**、選択集合と結果の照合も完了。
- 新規の境界2件は、購入上限5と在庫上限3を通常画面で検証。U−1とUを受理し、累積U+1を拒否し、カート再表示後もUを維持した。
- **QA全体の機械判定はブロック**。上流owner verifier 5件はすべて妥当。2条件を扱うcoverage-analysisとqa-workflow共通完了ゲートが停止。購入画面の失敗ではない。
- E2Eと統合の母集団は別。正式承認planはなく、統合レポートの終了判定は undetermined（plan_not_approved）。本番リリース判断はしない。

## 工程と証跡

| 工程 | 実施と判定 | 証跡 |
| --- | --- | --- |
| 案件文脈・機能・仕様・問い | 購入フローと正本を確認。固定版の追跡ファイル3,000件を機械取得し、対象機能と未決を整理 | [計画](PLAN.md)、[トレース](TRACE.md) |
| QA要求・方式・計画管理 | 代表回帰、評価範囲、環境と停止基準を固定。組織による正式承認とは別 | [計画](PLAN.md)、[トレース](TRACE.md) |
| リスク・項目/条件分析・要求/条件/ケース設計 | Risk、TR、TCNを各6件。数量と古いカートでは同値分割、3値境界、判定表からCI 16件・設計TC 16件を生成。設計数と合格数は別 | [設計](design-replay.json)、[owner検証](workflow-evidence.json) |
| カバレッジ・反証レビュー | 仕様から実行の追跡をレビューし、未カバー範囲を明示。機械の複数条件集計は停止 | [トレース](TRACE.md) |
| E2E選定・画面／実装確認・補助実装 | 既存7件を仕様と照合し再利用。通常UIの境界を観測する補助2件を別に作成し独立レビュー | [補助テスト再現](REPRODUCE.md) |
| E2E／非E2E実行・異常分析 | 9件と33件。専用サーバー終了を確認。実行条件・異常・未確認を分離 | [実行事実](execution.json)、[Vitest照合](vitest-reconciliation.json) |
| 個別報告・統合報告 | 生のPlaywright API結果と標準JSON照合、runner別の選択集合を確認。異なる単位は合算しない | [集計入出力](reporting-bundle.json) |
| 評価・QA知識・回帰への引継ぎ | 評価5軸を計算。再実行と改善の候補を整理し、正式採用・効果は未確定 | [評価](evaluation-result.json)、下記 |

## 実行・結果分析

- Playwright 1.62.0、Chrome for Testing Headless Shell 160.0.8195.19。固定SUTからautomation用Webを構築。専用loopbackサーバーで、Playwright FullResult.status=passed、CLI 0、global error 0、9 primary・9 attempt。サーバー停止・ポートとPIDの消失・追跡対象ソース無変更を確認。traceは公開しない。先行Runとは録画条件が異なるので、経過時間の短縮比較はしない。
- Vitestは最初の存在しないproject指定がlistで停止。次に5件を実行して生結果は合格したが、選択外の28件がskip行として返り、owner照合の収集完了を満たさなかった。元の結果を削らず、同じ2ファイルの全33件を事前に列挙して別runで実行。33/33合格、skip 0、owner照合完了。[初回の暫定集計](reporting-filtered-diagnostic.json)も保持。
- 統合テストには数量0の更新、過剰数量時の状態保持、大きな状態変化、注文重複防止と在庫減算の確認が含まれる。実UIで同じ条件を全て通したわけではない。

## 成果物と次の判断

- 責務別の5 verifier（spec-analysis / test-analysis / test-requirement-design / test-condition-design / test-case-design）は valid=true。stateを改変せずに渡した複数条件の実入力で、別々の TCN-002 と TCN-004 の materialize unit が「materialize runtime unitが重複しています」とされ、coverage-analysisとqa-workflow共通ゲートが停止。TCNを個別に絞った診断は他方のmodelが対象に残ったため完了判定に使っていない。[実行指紋と停止記録](workflow-evidence.json)。
- 未確認: 実ブラウザで上限99が最小となる条件、ゲスト統合の衝突全組合せ、古いカートの判定表4行を独立した実UIでの確認、注文履歴の全条件。他ブラウザ、ネイティブ、本番・実決済は対象外。
- 回帰候補: 既存7件＋補助2件を同じシードで再実行し、数量境界と決済失敗からの復旧を継続監視。知識候補: FFmpeg等の実行依存を前置確認し、フィルタ時の選択外skipを未実行と区別する。正式採用、他案件の再利用、工数削減は未確認。スキルの複数条件集計とフィルタ照合は別修正候補。
- 製品、既存テスト、スキル、CIや本番設定は変更していない。実データなし。今回の成果物だけを保存。

Progress: 80% (4/5)。実行と証跡は完了。複数条件の機械閉鎖は未完了。

## 再検証：複数条件の機械完了と実行の再確認

前回のブロックを固定仕様と公開済み設計入力から再現し、[QA Workflow Skills #46](https://github.com/ryu-yoshikawa-pro-vision/qa-workflow-skills/pull/46) で修正した。元の中間ファイルを復元したのではない。別々のTCN-002／TCN-004を正本の所有関係と宣言範囲で照合し、正しい2件は受理、同一単位の重複・モデル欠落・取り違え・不正な所有元は停止する。独立レビューで出た境界を修正し、関連回帰と実案件を再実行した。

| 工程 | 再検証したこと | 判定 |
| --- | --- | --- |
| 仕様・リスク・要求・条件・ケース | 固定仕様から再生成し、5つのowner成果物の機械証拠を検証。16設計ケースとそのcoverage itemの対応を確認 | 5/5有効 |
| カバレッジ・共通ゲート | 修正前は同じ2条件で停止。修正版でcoverageとqa-workflowの `can_complete=true`、両方の最終成果物検証 `valid=true`。別に事前固定した統合scopeでE2E選定・統合報告ownerを加えて通過 | 設計＋選定・報告scopeで通過 |
| QA要求・方式・計画管理 | 草案の構造・読戻しを検証し、ChromiumとVitestの実データを各環境の計画管理へ照合 | 草案検証済み、正式承認なし。正式承認必須の統合scopeでは停止を確認 |
| E2E選定・実行・結果分析 | 事前選定と実データを照合。実Chromium 9/9、再試行なし、専用サーバー終了を確認。Vitest 33/33を別母集団で照合 | 選択範囲で合格 |
| 報告・評価 | 新しい証拠から統合報告を生成し、ownerで検証。評価5軸を再計算、総合点や省力効果は推定しない | 集計完了。承認済み計画なしで終了判定は未確定 |
| 回帰・QA Knowledge | 16設計ケースから次回の選択回帰候補10件を準備。正式TC実行数は0。数量超過の拒否と数量維持をセットで確認する観測を知識候補化 | 選択計画のみ。正規保存先未確定のため知識の正本登録は未実施 |

[機械検証の再現手順](recheck/REPLAY.md)・[固定した開始scopeと証拠](recheck/machine-replay-evidence.json)・[実行の照合](recheck/execution-recheck.json)・[統合報告](recheck/reporting-recheck.json)・[評価](recheck/evaluation-evaluate-axes-result.json)・[回帰と知識の引継ぎ](recheck/reuse-recheck.json)を別々に保存した。ブラウザ9件とVitest33件を設計16件や正式TCの合格へ読み替えない。

[Vitest名前絞り込みの再確認](recheck/vitest-filter-recheck.json)では固定母集団33件のうち、選択5件のみ合格・報告へ連携し、選択外28行は生データに残る。別のスキル修正として扱い、全件33件の実行結果に加算しない。

製品、既存テスト、CI設定、本番は未変更。他ブラウザ・ネイティブ・実決済・購入全条件は対象外。以前のブロックの記録は経緯として保持する。

Progress: 100% (7/7)。Run成果物の追跡対象作業。正式承認・本番判定・PRのCI状態とは区別する。

## 独立レビュー後の内容承認（2026-12-18）

[委任と承認範囲の記録](approval/DELEGATION.md)に、固定版のレビュー対象と結果を保存した。ローカルQA要求QAR-001を通常内容として承認し、承認済み要求の実読戻しに基づいてQA方式ARCH-001／ARCH-002を確定した。両成果物は担当スキルの構造・読戻し・現在性・完了とowner検証を通過した。

Chromium／Vitestの管理計画は、内容と実行結果の独立レビューを通過したが、認証済みの正式承認は付与していない。管理計画および統合報告の正式終了判定 `plan_not_approved` は変更なし。本番向けの業務QA範囲を拡張していない。
