# Scenario Shop ローカルQAの内容承認

## ローカルQAの内容承認

2026-12-18 11:34 JST、依頼者が「別のサブエージェントに確認させ、パスしたら承認として進める」と指示。独立レビュー担当が下記の固定版と公開証跡を照合し、対象範囲の内容を承認した。委任の元記録とレビュー回答は作業記録で照合し、公開成果物には私的な識別子を載せていない。

- scope: `scope:scenario-shop-purchase-local-qa`
- 固定仕様/SUT: `6950499244121acdcf8e7df1ad8d86145b1cc9cd`
- 実行と設計の公開証跡: [Training Storeの検証済み差分](https://github.com/ryu-yoshikawa-pro-vision/qa-training-store/tree/ca65a6f3cfb3f9be9c72e4578c5bfa77660c920d/runs/20261218-092550-JST)
- 元の機械検証を再生したSkills: `70efc8eb1ccf3a5a24c2b8011e8286fcf8474202`

| 対象 | 固定した確認対象 | 判定と扱い |
| --- | --- | --- |
| QA要求 | `artifact:qra-scenario-shop-purchase` rev 1、QAR-001。草案 SHA-256 `7bb6e4bd1f80ebd79ca6a9a972ecb5b211939906e6d7fda042f6a3f07c5fda74` | 仕様・対象・除外・成功条件が整合。ローカルQA要求の内容を承認 |
| QA方式 | `artifact:arch-scenario-shop-purchase` 草案 revision `24448a3ceffed77e084f5bde43d5406d4c044308e990bf7b1753c158dadcf589`、草案 SHA-256 `334a7f7654f82ca9b0415d0b68e8f5df5331177684fa8aa0713a36add65490e1` | システムテストと統合テストの役割を確認。承認済み要求を読み戻し、ARCH-001とARCH-002を確定 |
| 環境別管理計画 | `tm-plan:scenario-shop-purchase-local-browser` / `tm-plan:scenario-shop-purchase-local-integration`（既存証拠上の `tm-rev-0001`） | 実Chromium 9件、Vitest 33件の内容・証拠は受入。正式承認は付与していない |

[QA要求の保存packet](test-requirements-analysis-packet.json)と[方式の保存packet](test-architecture-design-packet.json)を実際に書き出して読み戻し、[担当スキルの検証結果](owner-verification.json)は両方とも valid、current、complete、owner verified。保存後のhashと要求の意味指紋で方式の依存を確認した。validatorによる本人・組織権限の認証は行っていない。

これは固定版・合成データ・ローカル代表フローの内容承認。正式なQA管理計画2件に必要な認証済み承認者・役割・版の記録はない。管理packetと統合報告の `plan_not_approved` は変更せず、旧計画の方式参照は新方式に黙って置き換えない。正規の計画変更・承認を行う場合は正本ownerが再確認する。本番や実決済、他ブラウザ・ネイティブ、全境界、全設計ケースの実行を承認していない。GitHubのマージ承認・本番自動デプロイ許可とQA計画の正式承認は別。
