# 実行報告（追記）

## 2026-12-18 16:19 JST: 開始

- 専用ブランチを現行mainから作り、合意済み計画を保存。対象製品のリビジョンを固定した。
- 顧客Web・管理Web・モバイル・工程検証・独立レビューを並列開始。
- 現時点は対象の固定と環境準備。機能合格数・全体合格率はまだ報告しない。
- Web・Native・機械ゲートの実績は別々に記録する。Nativeの別版CI実績は今回の合格に転用しない。

## 2026-12-18 16:24 JST: 第1波の中間判定

- 独立した仕様照合で、正式機能仕様11本・画面38（製品等37、テスト専用1）、明示BRとAC各23、UI状態58を確認。旧一次動作188は現行の実行件数に含めない。
- 23 ACから100件の設計を作成し、[6工程の検証票](machine/design-gates-receipt.json)と[設計ケース追跡表](machine/ac-to-cases.json)を保存。verified は設計データの妥当性で、製品100件の実行・合格ではない。
- [Nativeホスト側](native/local-receipt.json): Jest 92/92、Vitest 174/174。Androidランタイム・正式APK／iOSシミュレータビルドには含めない。
- Web標準ビルドを単独で生成。複数ブラウザー同時稼働時にクラッシュしたケースは、管理→顧客→横断の順で再実行する。試行を残し、製品不合格としては計上しない。
- 独立レビューで環境別計画に要修正あり。設計の証拠と実行元からの読戻し、隔離実行と正式承認を分離して再レビューする。

## 2026-12-18 16:39 JST: 独立レビュー後の更新

- [設計rev2](machine/ac-to-cases-rev2.json) は指摘の14ケースのみ期待を修正。残り86ケースとケースID・仕様参照を維持し、[6工程を再検証](machine/design-gates-receipt-rev2.json)。Web限定の期待を [設計の適用範囲](machine/design-scope-notes.md) に記録。
- QA要求は独立レビューを経てローカル内容を採用、方式は草案を採用。環境・正式承認・実行の成立とは分けた。[承認の境界](artifacts/workflow/LOCAL-CONTENT-REVIEW.md)。
- 公式Vitest runnerの結果は顧客306、管理88、Native-host 174。顧客と管理に同一ケース40件があるため合算しない。別の[個別結果と統合の状況](artifacts/workflow/closure-summary.json)を保存。全体の終了判定はまだ出さない。
- 管理の注文状態表示などは現行ブラウザーで差を確認し[個別記録](admin/findings.md)へ。顧客・横断の直列追試は継続中。Android／iOSの正式実行は対象ブランチでのMobile App CI待ち。
- [スキルの改善](artifacts/workflow/SKILL-IMPROVEMENT.md)を別ブランチに分けた。本Runの固定SHAは変更しない。

## 2026-12-18 16:46 JST: 顧客Web第1波の実行結果

- [固定SHAの実行票](customer/execution-wave1-receipt.json): 既存Playwrightはデスクトップ30/30、モバイルWeb 18/18、クロスロール23/23。初回環境起因で未判定だったものを同じSUT SHA・同版Chromiumで再実行して解消。
- [追加試験](customer/supplemental-adjudication.json): 22論理ケースの20は合格、2は不合格。模擬残高不足・利用拒否で失敗理由が本文に出ない同一の製品差。試験側の指定誤り8件は別試行を残して修正・再試験済み。
- [顧客の機能台帳](customer/action-coverage-wave1.json)は旧117動作との照合段階。代表条件31 PASS、1 FAIL、85 NOT RUN。旧母集団の現行適用、重複、対象外を再精査して不足を埋める。既存テスト71成功は全機能合格ではない。
- 独立した横断・管理の残試験は順番に継続。5分以上かかるブラウザー処理を並列で重ねず、工程レビューと証跡集約を並列で行う。モバイル正式環境は未起動、また正式管理計画の承認は未取得。
