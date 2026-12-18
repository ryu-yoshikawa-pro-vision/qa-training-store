# 横断QA: 一巡目と独立監査

- 仕様・製品 8791a11fcfe3618fe6984ae3a775453fdf76fa74 / QA Workflow Skills ede61ead6c46850eda46f4f31059d207d6b3fa54
- 対象は標準ビルド手順の同一コミットから作成した合成データの automation Web。ブラウザプロジェクトは Playwright 1.62.0、Chromium CfT 151.0.7922.34、Firefox 153.0、WebKit 26.5（headless WPE、起動実体検証済み）。製品サーバーへの接続、既存の製品・仕様・テストの変更なし。
- `--list` によって既存19＝Chromium a11y 5 / mobile Chromium 4 / Firefox 5 / WebKit 5、追加12＝3ブラウザ×4を実行前固定。既存一覧 SHA256 `b03413e46793f1f8b8be8ccb86ec8e62174f14bacd9ad545fd795d84187259df`、追加一覧 SHA256 `7dbb7b36901490288a653c5ca0bddeaa9ef80323358a7bb4f033a1f05e286875`。
- 現行正式仕様の解析器で11機能仕様、BR/AC各23、38画面（Web正式37＋テスト専用1、Android25）、58状態（視覚必須56、対象外2）、94必須プラットフォーム組（desktop55 / tablet12 / mobile1 / small1 / Android25）。仕様Markdown・視覚構造の解析指摘は0件。これは構造確認であり、製品合格とは別。
- 旧台帳は画面操作172 / 独立Use Case16 / 旧UI状態20 / 横断要件79 / Use Case対応76、ID重複なし。旧版から正式編集はcheckout仕様、正本画像1。実装差分はUse Case6、Web/Native表示5（カート/購入/レビュー）、Dexie/SQLite 5、Webテスト4、Maestro3。app、seed、test-controlsには変更なし。旧checkout仕様由来の画面操作34は新項目と比較してから継承を判断する。

## 一巡目の結果

| 対象 | PASS | 製品FAIL候補 | テストFAIL | 環境BLOCKED |
| --- | ---: | ---: | ---: | ---: |
| Firefox 既存（製品1＋仕様/教材4） | 4 | 0 | 1 | 0 |
| WebKit 既存（製品1＋仕様/教材4） | 4 | 0 | 1 | 0 |
| Chromium 既存 5＋4 | 0 | 0 | 0 | 9 |
| Firefox 追加 4 | 1 | 0 | 0 | 3 |
| WebKit 追加 4 | 3 | 1 | 0 | 0 |
| Chromium 追加 4 | 0 | 0 | 0 | 4 |

- **製品（Firefox/WebKit共通）**：既存の顧客ストアフロントsmoke各1/1 PASS。仕様・教材各3/4 PASSは別分母。未実行と環境crashは合格にも製品不合格にも含めない。
- **既存 docs smoke**：2ブラウザとも `ui-ux-contract.html` の404参考画像の初期 `toBeVisible` が失敗。DOMに `loading="lazy"` の画像はある。製品アプリの404機能と別の仕様サイトテストであり、「画像が不存在」や製品FAILとはまだ判断しない。明示スクロール候補の再実行を予定。
- **XF-BVA-001-admin / operator**：管理UI 1023⇄1024、警告と安全に戻る導線。Firefox operator、WebKit両ロールPASS。他は初回起動／ページクラッシュでBLOCKED。
- **XF-BVA-002**：767/768で商品一覧から詳細。WebKit PASS。他は初回環境BLOCKED。
- **XF-A11Y-001**：WebKitのキーボード操作で検索候補・商品詳細遷移・主要見出し表示まではPASS。7.5秒後も見出しにフォーカスが移らずFAIL（根拠 `docs/spec/ui-ux-contract.md#アクセシビリティ`）。固定版 `src/presentation/pages/product-detail-page.tsx:162` の主要H1は `tabIndex` やフォーカス参照なし。同ファイルの `#reviews` 用参照を一般遷移の証拠にしない。Chromium/Firefoxは初回環境BLOCKED。現在は製品候補、クロスブラウザ再検証と加害影響の記録を残す。
- 900pxフィルタの既存ケースは1024→390のみ。正式の767/768、管理1023/1024、実装の899/900を同一条件にしない。
- a11y既存ケースが完走した場合でも代表22画面（テスト専用1を含む）のaxeと、限定されたキーボード操作であり、スクリーンリーダー実機・WCAG適合や全画面の確認ではない。

## 生結果のハッシュ（生ファイルは公開しない）

| 観測 | SHA256 |
|---|---|
| Firefox/WebKit 既存 | `5bbb37cd82983b431c125f9eea99257b4aade0042b3d0099e39dbf9fccab7ad6` |
| Firefox/WebKit 追加 | `1169bce892b426232eafc2a47a7ed8f2a384325f182828baae2436546cf7f5e3` |
| Chromium 既存 | `71c4d9959381a5c6672f8f5d287b132aaa0b7781907775d200dc9e35b90e8323` |
| Chromium 追加 | `97f9491eddd27132bfd8da46e002d42662df825899504c0e44643d2f6a9634c7` |

初回のローカルサーバー終了確認済み、対象checkoutの追跡状態は開始前と終了後が一致。再実行を初回結果の上書きに使わない。
