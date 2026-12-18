# QA工程タスク

## Now

- [x] 正式仕様からQA適用範囲・方式・母集団を固定した。
- [x] リスク・要求・条件・ケースを構造化し、owner検証を実施した。
- [x] ブラウザと非ブラウザで実行し、結果と片付けを確認した。
- [x] 実行・分析・評価・引継ぎ候補と検証証拠をまとめた。
- [ ] 複数TCNのcoverage-analysisを通し、workflowの機械閉鎖を確認する。

## Discovered

- Vitestは対象外skip行も出すため、収集完了と生の合格数を区別する。
- 数量と古いカートの別materialize結果が同じcoverage-analysisで重複と扱われる。

## Blocked

- coverage-analysisの全体集計。業務動作・上流owner・実行集計の成功とは区別する。
