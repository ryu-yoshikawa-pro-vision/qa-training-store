import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isSeq, parseDocument } from "yaml";
import { isNormativeSpecPath } from "./spec/build-spec";
import { isExternalLink, parseMarkdownFile } from "./spec/markdown";
import { collectNormativeSpecReferences } from "./spec/validate-spec";
import { validateTrainingCopyLayout } from "./training/validate-training-copy";
import { validateTrainingWorkflow } from "./training/workflow-contract";
import {
  isProvidedC10Execution,
  PROVIDED_C10_CASE_ID,
  WORKBOOK_HEADERS,
} from "./training/workbook-schema";

const REQUIRED_CURRICULUM_FILES = [
  "docs/curriculum/test-automation/README.md",
  "docs/curriculum/test-automation/00_learning-design.md",
  "docs/curriculum/test-automation/01_spreadsheet-test-design.md",
  "docs/curriculum/test-automation/02_competency-rubric.md",
  "docs/curriculum/test-automation/03_instructor-reference.md",
  ...Array.from({ length: 9 }, (_, index) => {
    const names = [
      "test-automation-foundations",
      "scenario-shop-analysis",
      "test-design-and-automation-selection",
      "playwright-foundations",
      "playwright-e2e-practice",
      "execution-and-failure-analysis",
      "maestro-native-automation",
      "test-management-and-maintainability",
      "part1-capstone",
    ];
    return `docs/curriculum/test-automation/part1/${String(index + 1).padStart(2, "0")}_${names[index]}.md`;
  }),
  ...Array.from({ length: 8 }, (_, index) => {
    const names = [
      "software-development-process",
      "git-version-control",
      "github-pull-request-review",
      "ci-github-actions",
      "playwright-ci",
      "native-ci-maestro",
      "ci-cd-quality-gates",
      "integration-design-capstone",
    ];
    return `docs/curriculum/test-automation/part2/${String(index + 1).padStart(2, "0")}_${names[index]}.md`;
  }),
] as const;

export type CurriculumSummary = {
  documents: number;
  workbookFiles: number;
  trainingProjects: string[];
};

function fail(message: string): never {
  throw new Error(`Curriculum validation failed: ${message}`);
}

function read(rootDir: string, relativePath: string): string {
  const absolutePath = path.join(rootDir, relativePath);
  if (!fs.existsSync(absolutePath)) fail(`missing required file: ${relativePath}`);
  return fs.readFileSync(absolutePath, "utf8");
}

function assertContains(text: string, token: string, context: string): void {
  if (!text.includes(token)) fail(`${context} is missing: ${token}`);
}

function headingsAtLevel(text: string, level: number): string[] {
  const prefix = "#".repeat(level);
  const headings: string[] = [];
  let inFence = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = new RegExp(`^${prefix}(?!#)\\s+(.+?)\\s*$`).exec(line);
    if (match?.[1] !== undefined) headings.push(match[1].replace(/\s+#+\s*$/, "").trim());
  }
  return headings;
}

export function validateCurriculumDocumentHeadings(rubric: string, instructor: string): void {
  const rubricLines = rubric.split(/\r?\n/);
  const levelDefinition = rubricLines.findIndex((line) => line.trim() === "## レベル定義");
  if (levelDefinition === -1) fail("Competency Rubric is missing H2 heading: レベル定義");
  const nextSection = rubricLines.findIndex(
    (line, index) => index > levelDefinition && /^##(?!#)\s+/.test(line),
  );
  const levelRows = rubricLines.slice(
    levelDefinition + 1,
    nextSection === -1 ? undefined : nextSection,
  );
  for (const level of ["レベル0", "レベル1", "レベル2", "レベル3"]) {
    const count = levelRows.filter((line) =>
      new RegExp(`^\\|\\s*${level}\\s*\\|`).test(line),
    ).length;
    if (count !== 1) fail(`Competency Rubric must contain exactly one level row: ${level}`);
  }

  const requiredInstructorSections = ["公開資料", "想定する契約", "代替案", "避けるべき例"];
  const instructorHeadings = headingsAtLevel(instructor, 2);
  for (const section of requiredInstructorSections) {
    const count = instructorHeadings.filter((heading) => heading === section).length;
    if (count !== 1) fail(`Instructor Reference must contain exactly one H2 heading: ${section}`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parsePackageScripts(text: string): Record<string, string> {
  const value: unknown = JSON.parse(text);
  if (!isRecord(value)) fail("package.json must be an object");
  const scripts = value.scripts;
  if (!isRecord(scripts)) fail("package.json scripts must be an object");
  const result: Record<string, string> = {};
  for (const [name, command] of Object.entries(scripts)) {
    if (typeof command !== "string") fail("package.json scripts must contain only string commands");
    result[name] = command;
  }
  return result;
}

export function validateCurriculumLinks(
  rootDir = process.cwd(),
  requiredFiles: readonly string[] = REQUIRED_CURRICULUM_FILES,
): void {
  for (const relativePath of requiredFiles) {
    const absolutePath = path.join(rootDir, relativePath);
    const parsed = parseMarkdownFile(absolutePath, relativePath);
    for (const link of parsed.links) {
      if (isExternalLink(link.target)) continue;
      const [targetPath = "", fragment] = link.target.split("#", 2);
      const normalizedSource = relativePath.replaceAll("\\", "/");
      const targetRelativePath = targetPath
        ? path.posix.normalize(path.posix.join(path.posix.dirname(normalizedSource), targetPath))
        : normalizedSource;
      const absoluteTarget = path.resolve(rootDir, targetRelativePath);
      if (!fs.existsSync(absoluteTarget))
        fail(`${relativePath}:${link.line} links to missing target: ${link.target}`);
      if (fragment === undefined || !targetRelativePath.toLowerCase().endsWith(".md")) continue;
      const targetMarkdown = parseMarkdownFile(absoluteTarget, targetRelativePath);
      let anchor = fragment;
      try {
        anchor = decodeURIComponent(fragment);
      } catch {
        // Invalid percent encoding cannot match a parsed heading anchor.
      }
      if (!targetMarkdown.headings.some((heading) => heading.anchor === anchor))
        fail(`${relativePath}:${link.line} links to missing fragment: ${link.target}`);
    }
  }
}

export function parseCsv(text: string, name = "workbook.csv"): string[][] {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let fieldClosed = false;

  const finishRow = (): void => {
    row.push(field);
    rows.push(row);
    row = [];
    field = "";
    fieldClosed = false;
  };

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index] ?? "";
    if (inQuotes) {
      if (character === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
          fieldClosed = true;
        }
      } else {
        field += character;
      }
      continue;
    }

    if (fieldClosed) {
      if (character === ",") {
        row.push(field);
        field = "";
        fieldClosed = false;
      } else if (character === "\r" || character === "\n") {
        if (character === "\r" && source[index + 1] === "\n") index += 1;
        finishRow();
      } else {
        fail(`${name} contains characters after a closing quote`);
      }
      continue;
    }

    if (character === '"') {
      if (field.length !== 0) fail(`${name} contains a quote inside an unquoted field`);
      inQuotes = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\r" || character === "\n") {
      if (character === "\r" && source[index + 1] === "\n") index += 1;
      finishRow();
    } else {
      field += character;
    }
  }

  if (inQuotes) fail(`${name} contains an unterminated quoted field`);
  if (row.length > 0 || field.length > 0) finishRow();
  return rows.filter((candidate) => !(candidate.length === 1 && candidate[0] === ""));
}

type WorkbookTable = { name: string; headers: readonly string[]; rows: string[][] };

function cell(table: WorkbookTable, row: string[], column: string): string {
  const index = table.headers.indexOf(column);
  return index < 0 ? "" : (row[index] ?? "");
}

function splitIds(name: string, field: string, value: string): string[] {
  if (value === "") return [];
  const ids = value.split(";");
  if (ids.some((id) => id.trim() !== id || id.length === 0))
    fail(`${name} uses whitespace or an empty item in ${field}`);
  if (new Set(ids).size !== ids.length) fail(`${name} repeats an ID in ${field}`);
  const pattern = field === "br_ids" ? /^BR-[A-Z0-9]+-\d{3}$/ : /^AC-[A-Z0-9]+-\d{3}$/;
  if (ids.some((id) => !pattern.test(id))) fail(`${name} has an invalid ${field} value: ${value}`);
  return ids;
}

const WORKBOOK_ID_PATTERNS: Record<string, RegExp> = {
  target_id: /^TARGET-[A-Z0-9]+-\d{3}$/,
  risk_id: /^RISK-[A-Z0-9]+-\d{3}$/,
  test_case_id: /^TC-[A-Z0-9]+-\d{3}$/,
};

function assertWorkbookId(name: string, rowLabel: string, field: string, value: string): void {
  const pattern = WORKBOOK_ID_PATTERNS[field];
  if (pattern === undefined) return;
  if (value === "") fail(`${rowLabel} requires ${field}`);
  if (!pattern.test(value)) fail(`${name} has an invalid ${field}: ${value}`);
}

function assertRepositoryPath(
  rootDir: string,
  name: string,
  column: string,
  value: string,
  requireExists = true,
): void {
  if (value === "") return;
  if (/^(?:[A-Za-z]:[\\/]|[\\/])/.test(value)) fail(`${name} has an absolute ${column}: ${value}`);
  const absolute = path.resolve(rootDir, value);
  const relative = path.relative(rootDir, absolute);
  if (relative.startsWith(`..${path.sep}`) || relative === "..")
    fail(`${name} has a path outside the repository: ${value}`);
  if (requireExists && !fs.existsSync(absolute))
    fail(`${name} has a non-existent ${column}: ${value}`);
}

function assertEvidenceReference(name: string, value: string): void {
  if (value === "") return;
  const normalized = value.replace(/\\/g, "/");
  const withoutValidHttpUrls = normalized.replace(/https?:\/\/[^\s/]+[^\s]*/gi, " ");
  const candidate = withoutValidHttpUrls.replace(/https?:/gi, " ");
  if (/\bfile:\/\/(?:\/|[A-Za-z]:\/)/i.test(candidate))
    fail(`${name} has a local file URI evidence reference: ${value}`);
  if (/(?:^|[^A-Za-z0-9_])[A-Za-z]:\S*/.test(candidate))
    fail(`${name} has a local absolute evidence reference: ${value}`);
  if (/(?:^|[^A-Za-z0-9_])\/\/[^\s/]/.test(candidate))
    fail(`${name} has a local absolute evidence reference: ${value}`);
  if (/(?:^|[^A-Za-z0-9_\/.])\/(?:\/|[^\s/])/.test(candidate))
    fail(`${name} has a local absolute evidence reference: ${value}`);
  if (/(?:^|[^.])\.\.(?:\/|$)/.test(candidate))
    fail(`${name} has an evidence reference outside the repository: ${value}`);
}

export function validateWorkbook(rootDir: string): number {
  const workbookRoot = path.join(rootDir, "training", "workbook");
  if (!fs.existsSync(path.join(workbookRoot, "README.md")))
    fail("training/workbook/README.md is missing");

  const tables: WorkbookTable[] = Object.entries(WORKBOOK_HEADERS).map(([name, headers]) => {
    const rows = parseCsv(read(rootDir, `training/workbook/${name}`), name);
    if (rows.length < 2) fail(`${name} must contain a small traceable sample row`);
    const header = rows[0] ?? [];
    if (header.length !== headers.length || header.some((value, index) => value !== headers[index]))
      fail(`${name} header does not match the canonical schema`);
    for (const [rowIndex, row] of rows.slice(1).entries()) {
      if (row.length !== headers.length)
        fail(`${name} row ${rowIndex + 2} has ${row.length} columns; expected ${headers.length}`);
    }
    return { name, headers, rows: rows.slice(1) };
  });

  const specReferences = collectNormativeSpecReferences(rootDir);
  const riskIds = new Set<string>();
  const testCaseIds = new Set<string>();
  const targetIds = new Set<string>();
  const executionContexts = new Set<string>();
  const unique = (set: Set<string>, value: string, name: string, field: string): void => {
    if (set.has(value)) fail(`${name} repeats ${field}: ${value}`);
    set.add(value);
  };

  for (const table of tables) {
    for (const [rowIndex, row] of table.rows.entries()) {
      const rowLabel = `${table.name} row ${rowIndex + 2}`;
      for (const [field, pattern] of [
        ["br_ids", /^BR-[A-Z0-9]+-\d{3}$/],
        ["ac_ids", /^AC-[A-Z0-9]+-\d{3}$/],
      ] as const) {
        const value = cell(table, row, field);
        const ids = splitIds(table.name, field, value);
        if (ids.some((id) => !pattern.test(id)))
          fail(`${rowLabel} has an invalid ${field}: ${value}`);
      }

      const specRef = cell(table, row, "spec_ref");
      if (
        (table.name === "01_target-risk.csv" || table.name === "02_test-cases.csv") &&
        specRef === ""
      ) {
        fail(`${rowLabel} requires spec_ref`);
      }
      if (specRef !== "") {
        if (!isNormativeSpecPath(specRef) || !fs.existsSync(path.join(rootDir, specRef)))
          fail(`${rowLabel} has an invalid normative spec_ref: ${specRef}`);
        if (!specReferences.has(specRef)) fail(`${rowLabel} has an unparsed spec_ref: ${specRef}`);
        for (const [field, ids] of [
          ["br_ids", splitIds(table.name, "br_ids", cell(table, row, "br_ids"))],
          ["ac_ids", splitIds(table.name, "ac_ids", cell(table, row, "ac_ids"))],
        ] as const) {
          const references = specReferences.get(specRef);
          if (references === undefined) fail(`${rowLabel} has an unparsed spec_ref: ${specRef}`);
          const known = field === "br_ids" ? references.brIds : references.acIds;
          for (const id of ids)
            if (!known.has(id)) fail(`${rowLabel} references unknown ${id} in ${specRef}`);
        }
      }

      if (table.name === "01_target-risk.csv") {
        const targetId = cell(table, row, "target_id");
        const riskId = cell(table, row, "risk_id");
        assertWorkbookId(table.name, rowLabel, "target_id", targetId);
        assertWorkbookId(table.name, rowLabel, "risk_id", riskId);
        unique(targetIds, targetId, table.name, "target_id");
        unique(riskIds, riskId, table.name, "risk_id");
      }
      if (table.name === "02_test-cases.csv") {
        const testCaseId = cell(table, row, "test_case_id");
        const riskId = cell(table, row, "risk_id");
        assertWorkbookId(table.name, rowLabel, "test_case_id", testCaseId);
        assertWorkbookId(table.name, rowLabel, "risk_id", riskId);
        if (!riskIds.has(riskId)) fail(`${rowLabel} references unknown risk_id: ${riskId}`);
        if (testCaseId === PROVIDED_C10_CASE_ID)
          fail(`${rowLabel} uses a reserved C10 test_case_id: ${testCaseId}`);
        unique(testCaseIds, testCaseId, table.name, "test_case_id");
      }
      if (table.name === "03_automation-mapping.csv") {
        const testCaseId = cell(table, row, "test_case_id");
        const decision = cell(table, row, "automation_decision");
        const implementationPath = cell(table, row, "implementation_path");
        assertWorkbookId(table.name, rowLabel, "test_case_id", testCaseId);
        if (!testCaseIds.has(testCaseId))
          fail(`${rowLabel} references unknown test_case_id: ${testCaseId}`);
        if (!new Set(["Automate", "Later", "Do not automate"]).has(decision))
          fail(`${rowLabel} has an invalid automation_decision: ${decision}`);
        if ((decision === "Later" || decision === "Do not automate") && implementationPath !== "")
          fail(`${rowLabel} must leave implementation_path blank for ${decision}`);
        assertRepositoryPath(rootDir, rowLabel, "implementation_path", implementationPath);
      }
      if (table.name === "04_execution-improvement.csv") {
        const testCaseId = cell(table, row, "test_case_id");
        const runContext = cell(table, row, "run_context");
        const result = cell(table, row, "result");
        assertWorkbookId(table.name, rowLabel, "test_case_id", testCaseId);
        if (runContext.trim() === "") fail(`${rowLabel} requires a non-empty run_context`);
        const contextKey = `${testCaseId}\u0000${runContext.trim()}`;
        if (executionContexts.has(contextKey))
          fail(
            `${rowLabel} repeats test_case_id and run_context: ${testCaseId} / ${runContext.trim()}`,
          );
        executionContexts.add(contextKey);
        if (!new Set(["Pass", "Fail", "Not run"]).has(result))
          fail(`${rowLabel} has an invalid result: ${result}`);
        if (!testCaseIds.has(testCaseId) && !isProvidedC10Execution(testCaseId, runContext))
          fail(`${rowLabel} references unknown test_case_id: ${testCaseId}`);
        const evidence = cell(table, row, "evidence");
        const diagnosticFields = ["evidence", "failure_category", "cause", "action", "improvement"];
        if (result === "Not run") {
          for (const field of diagnosticFields) {
            if (cell(table, row, field).trim() !== "")
              fail(`${rowLabel} must leave ${field} blank when result is Not run`);
          }
        }
        if (result === "Pass") {
          if (cell(table, row, "failure_category").trim() !== "")
            fail(`${rowLabel} must leave failure_category blank for Pass`);
          if (evidence.trim() === "") fail(`${rowLabel} requires evidence when result is Pass`);
        }
        if (result === "Fail") {
          for (const field of ["evidence", "failure_category", "cause", "action"]) {
            if (cell(table, row, field).trim() === "")
              fail(`${rowLabel} requires ${field} when result is Fail`);
          }
        }
        assertEvidenceReference(rowLabel, evidence);
      }
    }
  }
  return tables.length;
}

function validateTrainingAssets(rootDir: string): string[] {
  const config = read(rootDir, "playwright.training.config.ts");
  assertContains(config, 'testDir: "./training/playwright"', "Training Playwright config");
  for (const project of ["training-chromium", "training-mobile-chromium"]) {
    assertContains(config, `name: "${project}"`, "Training Playwright config");
  }
  for (const requiredPath of [
    "training/playwright/baseline",
    "training/playwright/exercises",
    "training/playwright/exercises/training-exercise-starter.spec.ts",
    "training/playwright/diagnostic-exercises",
    "training/playwright/support/reset-scenario.ts",
    "training/playwright/failure-exercises",
    "training/maestro/baseline",
    "training/maestro/exercises",
    "training/maestro/exercises/native-training-exercise.yaml",
    "training/maestro/failure-exercises",
    "training/github-actions/training-ci.yml",
    "training/github-actions/training-native-ci.yml",
    "scripts/training/prepare-training-copy.ts",
    "scripts/training/check-completion.ts",
    "scripts/training/run-playwright-with-receipt.ts",
    "scripts/training/materialize-training-handoff.ts",
    "scripts/training/restore-diagnostic-exercise.ts",
    "scripts/training/validate-training-copy.ts",
    "scripts/training/workflow-contract.ts",
    "scripts/training/maestro-runner.ts",
    "scripts/training/run-maestro-baseline.ts",
    "scripts/training/run-maestro-exercise.ts",
    "scripts/training/maestro-invocation.ts",
    "scripts/training/serial-resolution.ts",
    "scripts/native/windows/android-local.ps1",
    "tsconfig.training.json",
  ]) {
    if (!fs.existsSync(path.join(rootDir, requiredPath)))
      fail(`missing Training asset: ${requiredPath}`);
  }
  const nativeFlow = read(rootDir, "training/maestro/baseline/native-training-baseline.yaml");
  assertContains(nativeFlow, "com.ryuyoshikawa.scenarioshop", "Training Maestro baseline");
  assertContains(nativeFlow, "scenario-shop://test-control/reset", "Training Maestro baseline");
  const windowsAndroidHelper = read(rootDir, "scripts/native/windows/android-local.ps1");
  for (const required of [
    "RequirePhysicalDevice",
    "ro.kernel.qemu",
    "ro.boot.qemu",
    "Canonical Fresh Learner requires a physical Android device",
    "app.config.ts",
    "minSdkVersion",
    "ro.build.version.sdk",
    "ro.product.cpu.abilist",
    "service",
    "dumpsys",
    "isKeyguardShowing",
    "DeviceSerial",
  ])
    assertContains(windowsAndroidHelper, required, "Windows Android physical helper");

  const maestroRunner = read(rootDir, "scripts/training/maestro-runner.ts");
  for (const required of [
    "TRAINING_MAESTRO_OUTPUT_DIR",
    "resolveTrainingAndroidSerial",
    "buildMaestroInvocation",
    "spawnSync",
    "timeout: 300_000",
    "result.error",
    "result.status",
    "throw new Error",
    "export async function runMaestro",
  ])
    assertContains(maestroRunner, required, "Training Maestro shared runner");

  const nativeEntries = [
    [
      "scripts/training/run-maestro-baseline.ts",
      [
        'flowPath: "training/maestro/baseline/native-training-baseline.yaml"',
        'junitFileName: "training-native-baseline.xml"',
        'defaultOutputDirectory: "output/training/maestro"',
        "runMaestro({",
        "process.exitCode = 1",
      ],
    ],
    [
      "scripts/training/run-maestro-exercise.ts",
      [
        'flowPath: "training/maestro/exercises/native-training-exercise.yaml"',
        'junitFileName: "training-native-exercise.xml"',
        'defaultOutputDirectory: "output/training/maestro/exercise"',
        "runMaestro({",
        "process.exitCode = 1",
      ],
    ],
  ] as const;
  for (const [entryPath, required] of nativeEntries) {
    const entry = read(rootDir, entryPath);
    for (const token of required)
      assertContains(entry, token, `Training Maestro entry ${entryPath}`);
  }

  const maestroInvocation = read(rootDir, "scripts/training/maestro-invocation.ts");
  for (const required of ['"--device"', "--test-output-dir="])
    assertContains(maestroInvocation, required, "Training Maestro invocation");

  const expectedFailureRunner = read(rootDir, "scripts/training/run-expected-failure.ts");
  for (const required of [
    "mkdtempSync(",
    "PLAYWRIGHT_JSON_OUTPUT_FILE",
    "PLAYWRIGHT_HTML_OUTPUT_DIR",
    "--retries=0",
    '".zip"',
    '".png"',
    '".webm"',
    '"index.html"',
  ])
    assertContains(expectedFailureRunner, required, "Training expected-failure runner");

  const nativeLesson = read(
    rootDir,
    "docs/curriculum/test-automation/part1/07_maestro-native-automation.md",
  );
  for (const required of [
    "scripts/native/windows/android-local.ps1",
    "-Action Doctor",
    "adb devices -l",
    "RequirePhysicalDevice",
    "-DeviceSerial",
    "pnpm run training:native:baseline",
    "pnpm run training:native:exercise",
    "TRAINING_MAESTRO_OUTPUT_DIR",
    ".artifacts/native-local",
  ])
    assertContains(nativeLesson, required, "Native automation lesson");

  const webWorkflow = read(rootDir, "training/github-actions/training-ci.yml");
  const nativeWorkflow = read(rootDir, "training/github-actions/training-native-ci.yml");
  assertContains(
    webWorkflow,
    "PLAYWRIGHT_BASE_URL: http://127.0.0.1:8082",
    "Training Web Workflow",
  );
  assertContains(webWorkflow, 'PLAYWRIGHT_USE_PREBUILT_DIST: "true"', "Training Web Workflow");
  assertContains(
    webWorkflow,
    "run: pnpm run training:web:exercise:with-receipt",
    "Training Web Workflow",
  );
  assertContains(webWorkflow, "if: github.event_name == 'pull_request'", "Training Web Workflow");
  for (const [name, workflow] of [
    ["training-ci.yml", webWorkflow],
    ["training-native-ci.yml", nativeWorkflow],
  ] as const) {
    try {
      validateTrainingWorkflow(name, workflow);
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
    assertContains(workflow, "if: always()", name);
  }
  for (const required of [
    "runs-on: ubuntu-24.04",
    'java-version: "17"',
    'ANDROID_API_LEVEL: "34"',
    "google_apis",
    "x86_64",
    "KVM",
    "sys.boot_completed",
    "service check package",
    "ro.build.version.sdk",
    "ro.product.cpu.abi",
    'MAESTRO_VERSION: "2.8.0"',
    "maestro/bin/maestro",
    "--version",
    "timeout",
    "adb devices",
    "TARGET_SERIALS",
    '"${#TARGET_SERIALS[@]}" -ne 1',
    'test -x "$EMULATOR"',
    'test -x "$AVDMANAGER"',
    "-avd",
    "ANDROID_SYSTEM_IMAGE",
    "TRAINING_AVD_NAME",
    "Run Training Maestro baseline",
  ])
    assertContains(nativeWorkflow, required, "Training Android Workflow");
  return ["training-chromium", "training-mobile-chromium"];
}

function sourceWorkflowRows(rootDir: string, relativePath: string) {
  const workflow = parseDocument(read(rootDir, relativePath));
  if (workflow.errors.length) fail(`${relativePath} is not valid YAML`);
  return (...keys: string[]): Record<string, unknown>[] => {
    const rows = workflow.getIn(["jobs", ...keys]);
    if (!isSeq(rows)) fail(`${relativePath} is missing jobs.${keys.join(".")}`);
    const values: unknown[] = rows.toJSON();
    return values.filter(isRecord);
  };
}

export function validateCurriculum(rootDir = process.cwd()): CurriculumSummary {
  for (const relativePath of REQUIRED_CURRICULUM_FILES) read(rootDir, relativePath);
  const rubric = read(rootDir, "docs/curriculum/test-automation/02_competency-rubric.md");
  const instructor = read(rootDir, "docs/curriculum/test-automation/03_instructor-reference.md");
  for (const competency of Array.from(
    { length: 12 },
    (_, index) => `C${String(index + 1).padStart(2, "0")}`,
  )) {
    assertContains(rubric, competency, "Competency Rubric");
  }
  validateCurriculumDocumentHeadings(rubric, instructor);
  validateCurriculumLinks(rootDir);
  const workbookFiles = validateWorkbook(rootDir);
  const trainingProjects = validateTrainingAssets(rootDir);

  const scripts = parsePackageScripts(read(rootDir, "package.json"));
  const mobileExerciseScript = scripts["training:web:mobile:exercise"];
  if (
    mobileExerciseScript !==
    "playwright test training/playwright/exercises --config=playwright.training.config.ts --project=training-mobile-chromium"
  ) {
    fail(
      "training:web:mobile:exercise must run training/playwright/exercises with training-mobile-chromium",
    );
  }
  const desktopExerciseScript = scripts["training:web:exercise"];
  if (
    desktopExerciseScript !==
    "playwright test training/playwright/exercises --config=playwright.training.config.ts --project=training-chromium"
  ) {
    fail(
      "training:web:exercise must run training/playwright/exercises with training-chromium and playwright.training.config.ts",
    );
  }
  const nativeBaselineScript = scripts["training:native:baseline"];
  if (nativeBaselineScript !== "tsx scripts/training/run-maestro-baseline.ts") {
    fail("training:native:baseline must use run-maestro-baseline.ts");
  }
  const nativeExerciseScript = scripts["training:native:exercise"];
  if (nativeExerciseScript !== "tsx scripts/training/run-maestro-exercise.ts") {
    fail("training:native:exercise must use run-maestro-exercise.ts");
  }
  for (const scriptName of [
    "validate:curriculum",
    "typecheck:training",
    "training:web:baseline",
    "training:web:exercise",
    "training:web:exercise:with-receipt",
    "training:web:diagnostic",
    "training:web:mobile",
    "training:web:mobile:exercise",
    "training:web:expected-failure",
    "training:web:check-expected-failure",
    "training:completion:check",
    "training:native:baseline",
    "training:native:exercise",
    "training:copy:prepare",
    "training:copy:materialize",
    "training:copy:sync-handoff",
    "training:copy:validate",
  ]) {
    if (!scripts[scriptName]) fail(`package script is missing: ${scriptName}`);
  }
  const tsconfigTraining = read(rootDir, "tsconfig.training.json");
  assertContains(tsconfigTraining, "playwright.training.config.ts", "Training TypeScript config");
  assertContains(tsconfigTraining, "training/**/*.ts", "Training TypeScript config");
  let sourceWorkflows = ".github/workflows";
  if (fs.existsSync(path.join(rootDir, "training-copy-source.json"))) {
    validateTrainingCopyLayout(rootDir);
    sourceWorkflows = ".github/training-copy-source-workflows";
  }
  const web = sourceWorkflowRows(rootDir, `${sourceWorkflows}/ci.yml`);
  if (!web("style-quality", "steps").some((step) => step.run === "pnpm run validate:curriculum"))
    fail("Phase 1 CI is missing: pnpm run validate:curriculum");
  const matrix = web("e2e-chromium", "strategy", "matrix", "include");
  if (
    !matrix.some(
      (entry) =>
        entry.name === "training-web-baseline" &&
        entry.command === "pnpm run training:web:baseline",
    )
  )
    fail("Phase 1 CI is missing: command: pnpm run training:web:baseline");
  if (
    !web("e2e-chromium", "steps").some(
      (step) =>
        step.run === "${{ matrix.command }}" &&
        isRecord(step.env) &&
        step.env.PLAYWRIGHT_BASE_URL ===
          "${{ matrix.name == 'training-web-baseline' && 'http://127.0.0.1:8082' || 'http://127.0.0.1:8081' }}",
    )
  )
    fail("Phase 1 Training Web runtime is missing the dedicated baseline URL");

  const native = sourceWorkflowRows(rootDir, `${sourceWorkflows}/native-ci.yml`);
  const hasRunLine = (job: string, expected: string) =>
    native(job, "steps").some(
      ({ run }) =>
        typeof run === "string" &&
        run.split("\n").some((line) => line.trim().replace(/\s+\\$/, "") === expected),
    );
  if (!hasRunLine("detect", "'training/maestro/**'"))
    fail("Native change detection is missing: training/maestro/**");
  if (
    !hasRunLine(
      "android-runtime",
      '--flow "$GITHUB_WORKSPACE/training/maestro/baseline/native-training-baseline.yaml"',
    )
  )
    fail("Native Training baseline is missing: native-training-baseline.yaml");

  return { documents: REQUIRED_CURRICULUM_FILES.length, workbookFiles, trainingProjects };
}

function isMainModule(): boolean {
  return (
    process.argv[1] !== undefined &&
    pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
  );
}

if (isMainModule()) {
  const summary = validateCurriculum();
  console.log(
    `Curriculum validation passed: ${summary.documents} required documents, ${summary.workbookFiles} workbook files, ${summary.trainingProjects.join(" / ")}.`,
  );
}
