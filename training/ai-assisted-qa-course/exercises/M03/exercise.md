# M03 実技：検証責務から条件・Caseへ

> **外部AI機能の現在の状態：BLOCKED** — 外部AIチューター送信と新しい外部AI正式評価は現在実施しません。モデルへの送信を伴わない本人の予測・根拠照合・手動演習は続けてください。

## 入力

M02提出物またはこのモジュールの別ID公開サンプル、Cart仕様、商品検索仕様、固定Skill revision `7cc6cba7772de549841a39d71694cbafbc783324`を使います。

## 手順

1. 固定Skillのhelper/runtimeからcurrent Authority / Product Risk Entityを生成し、出力された参照とfingerprintを記録します。Scopeは別のEntityではないため、M02で意味・出典・revisionを定義した`SCOPE-...`参照と各行の整合を確認します。`TARGET-CART-001`をScopeとして流用しません。
2. 固定Skillの入力契約で `condition_structure(direct)` を実行し、未知キー、誤mode、未解決参照の失敗を区別します。
3. 一つの条件を選び、`condition_structure(direct)`から選択技法runtimeを実行します。公開開始サンプルでは在庫20・購入上限5から上限5と6の境界を導きます。実行時の数量はReset後に観測し、未確認値を前提にしません。
4. 統合実行とは別に、次の4技法をそれぞれ例題と異なる条件へ適用します。各行に条件、選んだ値/ルール/遷移、期待結果の根拠、適用限界、対応Case IDを記録します。

   | 技法 | 別条件の練習テーマ | 必ず示す判断 |
   | --- | --- | --- |
   | 同値分割 | `BR-CART-002`のゲストカート統合対象と除外候補 | 同じ結果になる入力群をまとめ、除外理由が異なる候補を同じ群へ混ぜない |
   | 境界値 | `BR-CART-001`の`variant-basic-shirt-02`（在庫3、購入上限5）の有効上限 | 事前数量2から上限3と超過4を比較し、4の拒否と変更前数量2の維持を確認する |
   | デシジョンテーブル | `BR-STOREFRONT-002`の商品検索。異なるブランドX/Yと在庫あり。練習の前提は商品が一つのブランドに属すること | 同一facet内のORと異なるfacet間のANDから8ルールを導き、XとYが同時に成立する2列を前提上の到達不能として区別する。残りのCaseと実データの準備可能性を確認する |
   | 状態遷移 | `BR-CART-002`のゲストカートから会員カートへの統合 | 統合前後のカートとguest cartの状態を対応させ、除外理由を結果へ残す |

   製品データや条件組合せが確認できない行は値を作らず、必要な入力と確認方法を未決として記録します。4技法すべてを固定Skillのruntimeで実行する必要はありません。Skill統合の機械証拠は、同一artifact群で実行した一つの選択技法についてのみ記録します。
5. `materialize_coverage(artifact)`でcurrent CIを作り、Caseを生成してTR→TCN→CI→Case→BR/ACの参照を照合します。4技法の練習Caseも技法ごとの行から追跡できるようにします。
6. 後半の「追加実践」でP01〜P05を先に行います。最初の4技法のworksheetは残し、P01〜P04の条件と期待を`condition-design.md`に、対応するCaseを`cases.md`に保存します。P05では技法を選んだ理由も記録します。追加実践のすべてをruntimeで実行する必要はありません。P06は次の検証が済んでから行います。
7. `verify_runtime_evidence` の入力だけを、`workspace/M03/condition-runtime-evidence.json`と`workspace/M03/case-runtime-evidence.json`にUTF-8（BOMなし）で保存します。`artifact_markdown`には現在の`condition-design.md`または`cases.md`の全文を入れます。先頭にBOMがあれば除いてください。`skill`、`normalized_skill_input`、`partial_rerun`、previous artifactには実際に使った値を記録します。テンプレートのplaceholderや自己申告の出力は証拠になりません。

### 条件とケースの検証入力をまとめて確認する

次のコード全体を、学習リポジトリのルートでBashに貼り付けて実行します。`&&` でつなぐのは、入力ファイルが見つからないときなどに処理を止め、前回の結果を誤って読み込まないためです。最後の照合だけを単独で実行しないでください。

```bash
python3 .agents/skills/test-condition-design/scripts/runtime_contract.py < workspace/M03/condition-runtime-evidence.json > workspace/M03/condition-verification-result.json &&
python3 .agents/skills/test-case-design/scripts/runtime_contract.py < workspace/M03/case-runtime-evidence.json > workspace/M03/case-verification-result.json &&
python3 - <<'PY'
import json
from pathlib import Path

for phase, filename in (("condition", "condition-design.md"), ("case", "cases.md")):
    request_path = Path(f"workspace/M03/{phase}-runtime-evidence.json")
    request = json.loads(request_path.read_text(encoding="utf-8"))
    if not isinstance(request, dict):
        raise SystemExit(f"BLOCKED: 入力はJSONオブジェクトにしてください: {request_path}")
    current = (request_path.parent / filename).read_text(encoding="utf-8-sig")
    saved = request.get("artifact_markdown")
    if (
        request.get("operation") != "verify_runtime_evidence"
        or request.get("skill") != f"test-{phase}-design"
        or not isinstance(saved, str)
        or saved.removeprefix("\ufeff").replace("\r\n", "\n").replace("\r", "\n") != current
    ):
        raise SystemExit(f"BLOCKED: {filename}と検証入力の対応を確認してください")
    result_path = Path(f"workspace/M03/{phase}-verification-result.json")
    result = json.loads(result_path.read_text(encoding="utf-8"))
    if not isinstance(result, dict):
        raise SystemExit(f"BLOCKED: 検証結果の形式を確認してください: {result_path}")
    empty_fields = (
        "issues", "missing", "extra", "incomplete_pairs", "duplicates",
        "missing_entities", "extra_entities", "duplicate_entities",
    )
    structure = result.get("current_structure_state")
    if (
        result.get("valid") is not True
        or any(result.get(field) != [] for field in empty_fields)
        or not isinstance(result.get("expected_runtime_units"), list)
        or not result["expected_runtime_units"]
        or not isinstance(result.get("actual_runtime_units"), list)
        or not result["actual_runtime_units"]
        or not isinstance(structure, dict)
        or not isinstance(structure.get("runtime_results"), list)
        or not structure.get("runtime_results")
    ):
        raise SystemExit(f"BLOCKED: {phase}のruntime証拠を受け入れられません: {result_path}")
print("条件・ケースの両方で現在の提出物と検証入力が一致し、valid=true（仕様との照合は別）")
PY
```

**注意**：固定helperは不正入力や`valid=false`でも終了コード0を返す場合があります。上記のJSON検査がBLOCKEDなら成功扱いにせず、`issues`・欠落・fingerprint/currentnessを確認してください。`current_structure_state`とMachine Runtime Resultの内容も照合し、モデル依存の評価と仕様意味上の採否は別に記録します。

Phase 1正式評価が将来再開された場合の設計では、配布元の固定revisionから同じhelperをPython 3.11で再実行し、request内のartifactが現在の提出物と一致することを検証します。現在、新しい外部AI正式評価はBLOCKEDで実行しません。JSON内のvalid=trueという自己申告だけでは通らず、モデル/技法runtimeの生成を実行していない場合は、決定論的helperの成功と分けて報告します。

## 提出物

`workspace/M03/condition-design.md`、`workspace/M03/cases.md`、2つのruntime request JSON。condition-designには4技法の別条件worksheetを含め、casesにはそれぞれのCase参照を記録します。runtime証拠と意味上のレビューを分けます。必要Entityがない場合は、具体的欠落と停止点を記録し、fixture成功を統合PASSと報告しません。

## 理解ノード別の追加確認

既存の演習で得られた証拠を再利用できます。各理解ノードについて本人の判断・操作・結果を区別し、未実施は未実施として記録してください。

- **K-M03-06**：テスト条件とリスクから技法を選び、不採用の理由も説明できる
- **K-M03-07**：論理的な到達不能、データの未準備、未決仕様を区別できる
- **K-M03-08**：runtimeの成功と期待結果の根拠・設計の意味的な正しさを区別できる

## 追加実践：既存の4技法を初見条件へ適用する（P01〜P06）

直前の4技法worksheetは残します。ここでは**条件・期待が異なる入力**へ転用し、単に技法名を当てずに判断根拠を示します。配布済み正式仕様のrevisionを確認し、実データ未準備と論理上の到達不能を混同しません。P01〜P05で作ったCaseは、M04の独立レビュー候補です。

1. **P01 同値分割を別の制約へ移す（M03-01）**：`BR-CART-003`のカート再検証で、公開停止、価格変更、在庫0、通常状態を区別します。「次の手続きへ進めない」という結果だけを理由に1クラスへ統合してよいかを、必要な利用者操作・根拠から判断します。**証拠**：前提が異なる4クラス、代表値、期待、分けた理由、少なくとも2 Case。
2. **P02 有効上限が変わるときの境界（M03-02）**：**仕様の数式を学ぶための仮想データ**として「在庫4・購入上限2・現在1」と「在庫2・購入上限6・現在1」を比較します。各条件で許容上限の直前・等しい値・超過値の操作と拒否後の保持数量を導きます。実際のSeedで再現できると仮定しません。**証拠**：2条件×3境界の表、どの制約が支配的か、実行前に必要なSeed。
3. **P03 複合条件のデシジョンテーブル（M03-03）**：`BR-CART-003`の価格変更の有無と、在庫切れの有無を2値で組み合わせて4ルールにします。各ルールでチェックアウト可否、ユーザーによる承認や明細修正の必要性、**両方同時に起きた場合の未明示の処理順**を区別します。**証拠**：4行、仕様で決まる期待、決まらない期待と質問。
4. **P04 途中で拒否される状態遷移（M03-04）**：`BR-CART-001`の許容上限3・初期数量1という仮想状態から、数量2への変更→数量4への変更要求→数量0指定、の順に状態図と遷移表を作ります。2番目の拒否では数量2を維持し、3番目は明細削除の業務規則として扱います。**Web UIで数量0を選択できることは前提にしません。** **証拠**：操作前後、禁止/拒否、UIからの実行可否。
5. **P05 技法を選び直す（M03-01〜04）**：「再検証の4状態」「支配する上限が変わる2条件」「価格と在庫の組合せ」「数量の連続変更」のうち2題材を選び、主に使う技法・補助技法・不採用の理由を記録します。たとえば表ができても期待が未決ならCaseを実行可能とはしません。**証拠**：条件→技法→選定理由→Case→必要データ。
6. **P06 固定Skillの機械検証と人の意味評価（M03-05）**：既存の`condition-runtime-evidence.json`と`case-runtime-evidence.json`を改変せず、検証した2件の`valid/issues/missing/extra`を記録します。**一時コピー**の`artifact_markdown`にある`Machine Runtime Input`の参照IDを1つだけ誤った値に変えます。コピーを対応するhelperだけに入力し、`valid`と`issues`を確認します。本文だけの変更や、提出物との全文不一致によるBLOCKEDは、この負例の証拠になりません。次にhelperでvalidなCaseでも仕様に反する期待を含められる可能性を説明します。**証拠**：本番2件の結果、一時的な負例の結果、仕様レビューの採否。

**完了確認**：最初のworksheetの転記は、独立した実践に数えません。P06の記録などで検証後にどちらかのMarkdownを変更したら、必要なSkill処理をやり直し、両方の検証入力を作り直します。「条件とケースの検証入力をまとめて確認する」のコード全体を再実行し、最終版との一致を確認してください。

## AIチューターで反復する補助練習（実動作・正式評価は別）

外部AIチューター送信は現在BLOCKEDです。この演習では送信せず、`未実行 / BLOCKED`と理由を記録し、AI回答を創作しません。将来利用再開が明示された場合も、別途案内されたProvider・料金・データ保持条件を本人が確認し、明示的に同意するまで送信しません。チューターは読取り専用であり、コマンド実行・ファイル編集・正式採点・提出代行を許可しません。

1. **説明**：同値分割・境界値・デシジョンテーブル・状態遷移の違いを説明してもらい、教材の参照見出しを本人が開いて照合する。
2. **段階ヒント**：在庫4・購入上限2・現在数量1の許容境界を考えるヒントを1段階だけ頼む。完成答案を先に求めず、自分で次の判断をする。
3. **別条件練習**：在庫6・購入上限4・現在数量2から数量5を要求する別条件の境界Caseを設計する。AIの答えを参照する前に本人の予測と仕様根拠を記録する。
4. **誤解別の復習**：「Webの数量selectから存在しない値0や上限超過値を直接指定できる」という誤解を実装境界と照合する。チューターに該当見出しを示してもらい、本人が原文で正誤を確認する。
5. **再挑戦**：別の条件でTR→TCN→CI→Case→BR/ACを本人が再度たどり、未決/未実行を残す。前と異なる条件で本人の答えを作り、採否・不足・復習箇所を残す。

対話全文やSecretを提出ファイルへ転記せず、**本人の予測・修正理由・参照節・未確認**だけを必要に応じて記録します。チューターが適切に説明した事実は本人の達成を意味せず、実技・`course:assess`の独立正式AI採点へ合格として流用しません。
