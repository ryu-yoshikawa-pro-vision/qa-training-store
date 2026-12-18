# 全工程QAの決定論的検証を再現する

対象はScenario Shopの代表購入フロー。別途保存した実行結果と区別し、設計ケース16件はそのまま実行件数には加算しない。前回の入力を復元したのではなく、固定版の仕様本文と前回の公開済み設計入力から再生成する。

## 固定版

- 仕様と製品実装: `qa-training-store@6950499244121acdcf8e7df1ad8d86145b1cc9cd`
- 再実行したビルドと前回の設計資料: [Draft PR #239](https://github.com/ryu-yoshikawa-pro-vision/qa-training-store/pull/239) の `c508253aaccabbd24e403c0945f47ed8a1766cfe`。上記製品版との差はRun成果物のみ。
- QAスキルの比較元: `7557eb3c4eedcedbb9bb018de1afa16f8ac16908`
- 修正候補: [qa-workflow-skills PR #46](https://github.com/ryu-yoshikawa-pro-vision/qa-workflow-skills/pull/46) の `70efc8eb1ccf3a5a24c2b8011e8286fcf8474202`。この検証はマージや本番リリースを意味しない。

## 実行方法

空の作業ディレクトリに、[workflow-replay.py.txt](workflow-replay.py.txt) と [plan-selection-replay.py.txt](plan-selection-replay.py.txt) をそれぞれ `workflow-replay.py` と `plan-selection-replay.py` として保存してから実行する。チェックアウトと実行結果は作業ディレクトリ内に書き出される。外部サービスには書き込まない。

```sh
git clone --no-checkout https://github.com/ryu-yoshikawa-pro-vision/qa-training-store training
git -C training fetch origin pull/239/head
git -C training checkout --detach 6950499244121acdcf8e7df1ad8d86145b1cc9cd
git clone --no-checkout https://github.com/ryu-yoshikawa-pro-vision/qa-workflow-skills skills
git -C skills fetch origin pull/46/head
git -C skills checkout --detach 7557eb3c4eedcedbb9bb018de1afa16f8ac16908
python3 -B workflow-replay.py skills baseline
git -C skills checkout --detach 70efc8eb1ccf3a5a24c2b8011e8286fcf8474202
python3 -B workflow-replay.py skills corrected
python3 -B plan-selection-replay.py skills corrected draft
```

比較元・修正版の `summary.json` に各owner検証、カバレッジ、共有workflowゲート、ケースの対応を保存する。成功の場合も、製品全体・実行済み集合・正式承認を同一視しない。全工程の自動判定結果は `machine-replay-evidence.json` を参照。

最後のコマンドはQA要求、方式、E2E選定、計画管理の草案を再計算する。今回の実行証拠を追加照合する場合は、4番目の引数に `PLAN.md`、`execution-recheck.json`、`reporting-recheck.json` と手元の生Playwright/Vitest JSONを含むディレクトリを指定する。生JSONを公開したり、公開要約から生JSONを復元したりしない。ローカルで自己取得したネイティブレポートに限り、そのハッシュを実行証拠と照合する。照合が成立しない場合は受理しない。

機械判定と、正式承認・本番リリース判断は別。ローカルQA結果は取得済みで、草案の正式承認や本番リリース判断は行っていない。

回帰とQA Knowledgeの候補は、同ディレクトリに [run-candidate-reuse.py.txt](run-candidate-reuse.py.txt) を保存し、再生成した設計正本と公開用の [execution-recheck.json](execution-recheck.json) を引数にして確認する。

```sh
python3 -B run-candidate-reuse.py.txt corrected skills execution-recheck.json
```

[Vitestの絞り込み比較](vitest-filter-recheck.json)にある `exit_code` はVitest本体の値。従来のSkills側は照合未完了、修正後は選択5件の取得・下流への報告が完了する。選択外28件は実行されたとは数えない。

新しい共有ゲートでは、設計scopeに実データを照合した選定・報告を加え、両ownerを含めた機械完了を確認した。正式承認を必須scopeへ加える対照では、QA要求、方式、両環境の計画の計4 scopeが未承認で停止した。いずれも各起動前に独立したscopeを固定し、前回の開始記録は変更していない。
