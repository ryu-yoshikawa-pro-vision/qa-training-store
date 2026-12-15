import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseMarkdownFile, renderMarkdown } from "../../scripts/spec/markdown";

const root = process.cwd();
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");
const manifest = JSON.parse(read("training/course-sync/manifest.json"));
const entries = manifest.external_skill_files;

function requirePinned(sourcePath) {
  const matches = entries.filter((entry) => entry.source_path === sourcePath);
  expect(matches, sourcePath).toHaveLength(1);
  expect(matches[0].target_path).toBe(`.agents/${sourcePath}`);
  expect(matches[0].blob_sha).toMatch(/^[0-9a-f]{40}$/);
  expect(matches[0].size).toBeGreaterThan(0);
  return matches[0];
}

describe("Phase 1 fixed Skill and runtime evidence preparation", () => {
  it("uses one complete fixed distribution with the M02-M03 Skill-local entrypoints", () => {
    expect(manifest.external_skill_source).toMatchObject({
      repository: "ryu-yoshikawa-pro-vision/qa-workflow-skills",
      commit: "7cc6cba7772de549841a39d71694cbafbc783324",
    });
    // Skill files may be added to the pinned manifest without changing this contract.
    expect(new Set(entries.map((entry) => entry.source_path)).size).toBe(entries.length);
    expect(new Set(entries.map((entry) => entry.target_path)).size).toBe(entries.length);
    const paths = [
      "skills/spec-analysis/SKILL.md",
      "skills/spec-analysis/scripts/authority_entities.py",
      "skills/test-analysis/SKILL.md",
      "skills/test-analysis/scripts/risk_matrix.py",
      "skills/test-analysis/scripts/analysis_entities.py",
      "skills/test-requirement-design/SKILL.md",
      "skills/test-requirement-design/scripts/requirement_structure.py",
      "skills/test-condition-design/SKILL.md",
      "skills/test-condition-design/scripts/condition_structure.py",
      "skills/test-condition-design/scripts/bva.py",
      "skills/test-condition-design/scripts/materialize_coverage.py",
      "skills/test-case-design/SKILL.md",
      "skills/test-case-design/scripts/case_structure.py",
    ];
    const sharedRuntimePath = "skills/spec-analysis/scripts/runtime_contract.py";
    const sharedRuntimeSha = requirePinned(sharedRuntimePath).blob_sha;
    for (const skill of ["test-analysis", "test-condition-design", "test-case-design"]) {
      const runtimePath = `skills/${skill}/scripts/runtime_contract.py`;
      paths.push(runtimePath);
      expect(requirePinned(runtimePath).blob_sha).toBe(sharedRuntimeSha);
    }
    for (const sourcePath of paths) requirePinned(sourcePath);
  });

  it("keeps the M02/M03 real specification, Risk and Scope distinct", () => {
    const cart = read("docs/spec/features/cart.md");
    const workbook = read("training/workbook/01_target-risk.csv");
    const riskSample = read("training/ai-assisted-qa-course/inputs/M03/public-risk-input.csv");
    const m02 = read("training/ai-assisted-qa-course/inputs/M02/start.md");
    const m03 = read("training/ai-assisted-qa-course/inputs/M03/start.md");
    expect(cart).toContain("### BR-CART-001");
    expect(cart).toContain("#### AC-CART-001");
    expect(cart).toContain("自動補正を行わずに操作全体を拒否");
    const riskLine = workbook.split(/\r?\n/).find((line) => line.includes("RISK-CART-001"));
    expect(riskLine).toBeTruthy();
    expect(riskSample.split(/\r?\n/)[1]).toBe(riskLine);
    expect(m02).toContain("SCOPE-001");
    expect(m02).toContain("在庫を3");
    expect(m03).toContain("SCOPE-101");
    expect(m03).toContain("在庫20");
    expect(m03).toContain("購入上限5");
    expect(m03).toContain("独立したMachine Entityではありません");
    expect(m03).toContain("Riskの出典は");
    const authorityHeading = /^## 固定Authority helperに渡す入力（未実行の準備例）$/gm;
    const headings = [...m03.matchAll(authorityHeading)];
    expect(headings).toHaveLength(1);
    const afterHeading = m03.slice(headings[0].index + headings[0][0].length);
    const nextHeading = afterHeading.search(/^## /m);
    const authoritySection = nextHeading === -1 ? afterHeading : afterHeading.slice(0, nextHeading);
    const requestBlocks = [...authoritySection.matchAll(/```json\r?\n([\s\S]*?)\r?\n```/g)];
    expect(requestBlocks).toHaveLength(1);
    const request = JSON.parse(requestBlocks[0][1]);
    expect(Object.keys(request)).toEqual(["authorities"]);
    expect(request.authorities).toHaveLength(2);
    expect(request.authorities.map((row) => row.authority_id)).toEqual([
      "AUTH-CART-BR001",
      "AUTH-CART-AC001",
    ]);
    expect(request.authorities.map((row) => row.active_content.spec_id)).toEqual([
      "BR-CART-001",
      "AC-CART-001",
    ]);
    expect(request.authorities.every((row) => row.scope === "SCOPE-101")).toBe(true);
    expect(request.authorities.every((row) => row.source_refs.length === 1)).toBe(true);
    expect(request.authorities.map((row) => row.source_refs[0])).toEqual([
      "docs/spec/features/cart.md#BR-CART-001",
      "docs/spec/features/cart.md#AC-CART-001",
    ]);
    expect(m03).toContain("未実行の準備例");
  });

  it("uses the matching runtime helper per skill and rejects false-positive process exit 0", () => {
    const exercise = read("training/ai-assisted-qa-course/exercises/M03/exercise.md");
    const lesson = read("docs/curriculum/ai-assisted-qa/modules/M03/README.md");
    const condition = JSON.parse(
      read("training/ai-assisted-qa-course/exercises/M03/condition-runtime-evidence-template.json"),
    );
    const testCase = JSON.parse(
      read("training/ai-assisted-qa-course/exercises/M03/case-runtime-evidence-template.json"),
    );
    for (const name of ["condition", "case"]) {
      const template = name === "condition" ? condition : testCase;
      expect(template.operation).toBe("verify_runtime_evidence");
      expect(template.partial_rerun).toBe(false);
      expect(template.previous_artifact_markdown).toBeNull();
      expect(template.artifact_markdown).toContain("Replace this placeholder");
      expect(exercise).toContain(`workspace/M03/${name}-runtime-evidence.json`);
      expect(exercise).toContain(`workspace/M03/${name}-verification-result.json`);
    }
    expect(condition.skill).toBe("test-condition-design");
    expect(testCase.skill).toBe("test-case-design");
    for (const [skill, artifact] of [
      ["test-condition-design", "condition"],
      ["test-case-design", "case"],
    ]) {
      const call = `python3 .agents/skills/${skill}/scripts/runtime_contract.py < workspace/M03/${artifact}-runtime-evidence.json`;
      expect(exercise).toContain(call);
      expect(lesson).toContain(call);
      const expectedResultPath = `result_path = Path(f"workspace/M03/{phase}-verification-result.json")`;
      expect(exercise).toContain(expectedResultPath);
      expect(lesson).toContain(`${artifact}-verification-result.json`);
    }
    expect(exercise).not.toContain(
      "test-condition-design/scripts/runtime_contract.py < workspace/M03/case-runtime-evidence.json",
    );
    expect(exercise).toMatch(/P01〜P05[\s\S]*`verify_runtime_evidence`/);
    expect(exercise).toContain('result.get("valid") is not True');
    expect(exercise).toContain('not structure.get("runtime_results")');
    expect(exercise).toContain('"missing_entities", "extra_entities", "duplicate_entities"');
    expect(exercise).toContain("不正入力や`valid=false`でも終了コード0");
  });

  it.runIf(process.platform === "linux")(
    "M03の公開手順で前回の結果や別の提出物を採用しない",
    () => {
      const file = "training/ai-assisted-qa-course/exercises/M03/exercise.md";
      const template = document.createElement("template");
      template.innerHTML = renderMarkdown(parseMarkdownFile(path.join(root, file), file));
      const keys = [...template.content.querySelectorAll("li code")].map(
        (node) => node.textContent,
      );
      expect(keys).toEqual(
        expect.arrayContaining([
          "verify_runtime_evidence",
          "artifact_markdown",
          "normalized_skill_input",
        ]),
      );
      const script = [...template.content.querySelectorAll("pre code.language-bash")]
        .map((block) => block.textContent)
        .find((text) => text.includes("condition-verification-result.json"));
      expect(script).toBeTruthy();

      // helperの出力は合成値。配布版の実行や学習者の修了を検証するテストではない。
      const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "m03-verification-"));
      const work = path.join(cwd, "workspace/M03");
      const run = (expected, reason) => {
        const result = spawnSync("bash", ["--noprofile", "--norc"], {
          cwd,
          input: script + "\n",
          env: { PATH: process.env.PATH, PYTHONUTF8: "1" },
          encoding: "utf8",
          timeout: 5000,
        });
        expect(result.error).toBeUndefined();
        expect(result.status, result.stderr + result.stdout).toBe(expected);
        if (reason) expect(result.stderr).toContain(reason);
      };
      try {
        fs.mkdirSync(work, { recursive: true });
        for (const [phase, name] of [
          ["condition", "condition-design.md"],
          ["case", "cases.md"],
        ]) {
          const skill = `test-${phase}-design`;
          const dir = path.join(cwd, ".agents/skills", skill, "scripts");
          fs.mkdirSync(dir, { recursive: true });
          const result = {
            valid: true,
            issues: [],
            missing: [],
            extra: [],
            incomplete_pairs: [],
            duplicates: [],
            missing_entities: [],
            extra_entities: [],
            duplicate_entities: [],
            expected_runtime_units: [phase],
            actual_runtime_units: [phase],
            current_structure_state: { runtime_results: [phase] },
          };
          fs.writeFileSync(
            path.join(dir, "runtime_contract.py"),
            `print('${JSON.stringify(result)}')`,
          );
          fs.writeFileSync(path.join(work, name), phase);
          fs.writeFileSync(
            path.join(work, `${phase}-runtime-evidence.json`),
            JSON.stringify({
              operation: "verify_runtime_evidence",
              skill,
              artifact_markdown: phase,
            }),
          );
        }
        run(0);
        const revised = "case\n\nP06: 検証結果を記録\n";
        fs.writeFileSync(path.join(work, "cases.md"), "\ufeff" + revised.replaceAll("\n", "\r\n"));
        run(1, "BLOCKED: cases.md");
        const input = path.join(work, "case-runtime-evidence.json");
        const request = JSON.parse(fs.readFileSync(input, "utf8"));
        const original = JSON.stringify({ ...request, artifact_markdown: revised });
        fs.writeFileSync(input, original);
        run(0);
        fs.writeFileSync(input, original.replace("test-case-design", "test-condition-design"));
        run(1, "BLOCKED: cases.md");
        fs.writeFileSync(input, original);
        const helper = path.join(
          cwd,
          ".agents/skills/test-case-design/scripts/runtime_contract.py",
        );
        const success = fs.readFileSync(helper, "utf8");
        fs.writeFileSync(helper, success.replace('"valid":true', '"valid":false'));
        run(1, "BLOCKED: caseのruntime");
        fs.writeFileSync(helper, success);
        fs.unlinkSync(path.join(work, "condition-runtime-evidence.json"));
        run(1, "condition-runtime-evidence.json");
      } finally {
        fs.rmSync(cwd, { recursive: true, force: true });
      }
    },
  );

  it("keeps tutor practice and formal assessment separate while blocking external sends", () => {
    for (const module of ["M00", "M01", "M02", "M03", "M04"]) {
      const lesson = read(`docs/curriculum/ai-assisted-qa/modules/${module}/README.md`);
      expect(lesson, module).toContain("**現在の外部AI機能：BLOCKED**");
      expect(lesson, module).toContain("course:tutor");
      expect(lesson, module).not.toMatch(/^\s*(?:pnpm\s+)?course:tutor\b/m);
      const exercise = read(`training/ai-assisted-qa-course/exercises/${module}/exercise.md`);
      expect(exercise, module).toContain("外部AI機能の現在の状態：BLOCKED");
      expect(exercise, module).toContain("外部AIチューター送信は現在BLOCKEDです");
      expect(exercise, module).not.toMatch(/^\s*(?:pnpm\s+)?course:tutor\b/m);
      for (const stage of [
        "**説明**",
        "**段階ヒント**",
        "**別条件練習**",
        "**誤解別の復習**",
        "**再挑戦**",
      ]) {
        expect(exercise, `${module}: missing tutor practice stage ${stage}`).toContain(stage);
      }
      expect(exercise).toContain("正式採点");
      expect(exercise).toContain("未実行 / BLOCKED");
    }
    const m04 = read("docs/curriculum/ai-assisted-qa/modules/M04/README.md");
    expect(m04).not.toContain("AIチューター（`pnpm course:tutor M04`）");
    expect(m04).toContain("course:assess");
    expect(m04).toContain("一次根拠確認待ちで現在BLOCKED");
    expect(m04).not.toMatch(/^\s*(?:pnpm\s+)?course:assess\b/m);
  });
});
