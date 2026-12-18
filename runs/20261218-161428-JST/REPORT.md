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

## 2026-12-18 16:51 JST: 管理Webと横断の第1波を完了、未検証を次波へ

- [管理Web](admin/result-wave1.md) は固定SHAで37ケースを照合し、通常合格35、受入との差2、未判定0。正式本文との不一致は注文一覧で決済・配送状態をそれぞれ識別できないこと。絞り込み後の一括選択の残留は補助仕様・既存期待との差を再現し、正式本文に判断根拠なし。後者を新たな製品不具合と断定しない。
- [横断](cross/execution-wave1.md): Chromium既存9件合格、Firefox/WebKitの製品スモーク各1件合格、追加の画面幅境界は9件合格。キーボード検索で商品詳細へ移動した後、主要見出しへフォーカスが移らない問題を3エンジンで独立再現。同一障害1件として扱う。
- 仕様／教材サイトでは遅延画像の初期可視性アサーションがFirefox/WebKitで各1件不合格。明示スクロールを足した試験候補は両方成功。製品障害や製品修正としては扱わない。
- 測定確認した製品仕様差は、顧客の決済失敗理由、管理の注文状態、横断のフォーカス。[正式スキルの欠陥候補照合](artifacts/workflow/cross-defect-final-receipt.json)を保存し、製品本体は読み取り専用のため修正していない。
- 顧客・管理の現行独立動作を再分類し、未検証と部分検証を対象に次波へ。視覚基準の新規撮影・比較およびモバイル正式実行、環境別管理計画の正式承認は未完了。

## 2026-12-18 16:59 JST: 追加機能を実行し、Web視覚の残りへ

- [顧客Web第3波](customer/customer-wave3-execution-results.json)は13件中12合格・1不合格。正式仕様は注文一覧にも履歴を表示するとしているが、同じ注文の詳細に2履歴が出ても一覧には現在の状態のみ。前提不成立の初回を除外し、[独立に照合](artifacts/workflow/customer-wave3-defect-report-receipt.json)。
- [顧客Web第4波](customer/customer-wave4-execution-results.json)は未実行だった4件を正式ビルドで再試験し、4件とも最終合格。[独立動作110行](customer/customer-wave4-crosswalk-reviewed.json)は代表Web合格73、仕様差2、部分24、下位層の証拠のみ11、証拠なし0。条件単位の未確認は残る。
- [管理の次波](admin/next-wave-result.json)5件は合格。製品Web母集団42は通常合格40、正式仕様差1、補助仕様・判断待ち1。[補助の合成draft試験2件](admin/supplemental-draft-result.json)は別集計で合格。[現行分類66行](admin/behavior-disposition-current.json)には残る条件を保持。
- [Web視覚の優先10組](cross/visual-web-priority.md)を撮影・比較。既存参照画像も一部の正式仕様差を内包するため、画像の一致を動作合格にしない。残59組は事前固定し、現在実行中。Android実操作・iOS正式ビルドは未起動、正式管理承認も未取得。

## 2026-12-18 17:06 JST: ローカルWeb工程をまとめ、正式環境待ち

- [統合判定](INTEGRATED-STATUS.md)を保存。Webの計画済み試験・再検証、視覚69組の新規撮影・比較を終えた。製品の正式仕様差4件、補助仕様判断待ち1件、試験側候補は分離。
- [全工程の証跡](artifacts/workflow/integration-status-receipt.json)と固定SHAを再照合。個別環境の結果・設計構造と、全体の完了・品質判断を分ける。全体は未完了。
- Mobile App CIの起動はまだ確認できていない。GitHub権限者による対象ブランチでの起動を待ち、Android実動作・APK・iOS正式ビルドはジョブごとの証拠で評価する。正式管理承認の確認も未完了。製品変更・マージ・デプロイは実施していない。
