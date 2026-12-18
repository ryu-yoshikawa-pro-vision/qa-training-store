import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as ts from "typescript";
import { parseCsv } from "../validate-curriculum";
import {
  C10_BEFORE_CONTEXT,
  C10_IMPROVEMENT_CONTEXT,
  isProvidedC10Execution,
  PROVIDED_C10_CASE_ID,
  WORKBOOK_AUTOMATION_DECISIONS,
  WORKBOOK_HEADERS,
  WORKBOOK_TEST_LAYERS,
  WORKBOOK_TOOLS,
  type WorkbookFilename,
} from "./workbook-schema";

export { PROVIDED_C10_CASE_ID };

const FULL_SHA = /^[0-9a-f]{40}$/;
const FORMAL_RECEIPT_PRODUCER = "training:web:exercise:with-receipt";
const FORMAL_PROJECTS = new Set(["training-chromium", "training-mobile-chromium"]);
const PROVIDED_TRAINING_CODE_PATHS = new Set(["training/playwright/support/reset-scenario.ts"]);
const PROVIDED_TRAINING_CASE_IDS = new Set(["TC-PRODUCT-001"]);
const CODE_DIGEST = /^[0-9a-f]{64}$/;

export const HANDOFF_DIRECTORIES = [
  "workbook",
  "code",
  "evidence",
  "receipts",
  "self-check",
] as const;

export const COMMON_SELF_CHECK_LESSONS = [
  "P1-01",
  "P1-02",
  "P1-03",
  "P1-04",
  "P1-05",
  "P1-06",
  "P1-08",
  "P1-09",
] as const;

export const PART2_SELF_CHECK_LESSONS = [
  "P2-01",
  "P2-02",
  "P2-03",
  "P2-04",
  "P2-05",
  "P2-07",
  "P2-08",
] as const;

// Reserved by P1-05 and training/workbook/README.md. In a Training Copy,
// 03_automation-mapping.csv is learner-editable, not a sample catalog.
const CANONICAL_SAMPLE_CASE_IDS = new Set(["TC-CART-001", "TC-CART-002"]);

const ID_PATTERNS = {
  target_id: /^TARGET-[A-Z0-9]+-\d{3}$/,
  risk_id: /^RISK-[A-Z0-9]+-\d{3}$/,
  test_case_id: /^TC-[A-Z0-9]+-\d{3}$/,
};

const SHA_FIELDS = [
  "training_copy_source_sha",
  "part1_distribution_sha",
  "submission_sha",
  "ci_sha",
  "execution_sha",
] as const;

const COMMON_COMPETENCIES = [
  "C01",
  "C02",
  "C03",
  "C04",
  "C05",
  "C06",
  "C07",
  "C09",
  "C10",
] as const;
const PART2_COMPETENCIES = [...COMMON_COMPETENCIES, "C11", "C12"] as const;

const PLAYWRIGHT_STATUSES = new Set([
  "passed",
  "failed",
  "timedOut",
  "skipped",
  "interrupted",
  "not-run",
]);

export type CompletionMode = "common" | "part2";
export type CompletionStatus = "PASS" | "INCOMPLETE" | "FAIL" | "BLOCKED" | "NOT_RUN";

type IssueKind = "incomplete" | "failure" | "blocked" | "not-run";

type Issue = {
  kind: IssueKind;
  message: string;
};

type WorkbookRow = Record<string, string>;

type WorkbookData = {
  tables: Record<string, WorkbookRow[]>;
  testCases: Map<string, WorkbookRow>;
  mappings: Map<string, WorkbookRow>;
  learnerCaseIds: string[];
  playwrightLearnerCaseIds: string[];
  nonUiAutomateCaseIds: string[];
  executionRows: WorkbookRow[];
  implementationToCaseIds: Map<string, string[]>;
};

type ExecutionCase = {
  case_id: string | null;
  title: string;
  track?: string;
  status: string;
  result?: string;
  code_digest: string | null;
  code_digests?: Record<string, string>;
  implementation_path?: string;
  evidence: string[];
  retries: {
    retry_index: number;
    status: string;
    duration_ms?: number;
    error?: string;
    evidence: string[];
  }[];
};

type ExecutionReceipt = {
  schema_version: number;
  kind: string;
  generated_at?: string;
  run: Record<string, unknown>;
  cases: ExecutionCase[];
};

type CompletionReceipt = {
  schema_version: 1;
  kind: "completion-receipt";
  generated_at: string;
  mode: CompletionMode;
  status: CompletionStatus;
  exit_code: 0 | 1;
  reasons: string[];
  checked_case_ids: string[];
  checked_outputs: Record<string, boolean>;
  execution_receipt_refs: string[];
  evidence_refs: string[];
  missing_requirements: string[];
  blocked_reason?: string;
  part1_distribution_sha?: string;
  training_copy_source_sha?: string;
  submission_sha?: string;
  ci_sha?: string;
  execution_sha?: string;
  required_competencies: string[];
  checked_competencies: string[];
  semantic_understanding: "NOT_EVALUATED";
  checked_at: string;
};

export type CompletionCheckResult = {
  root: string;
  status: CompletionStatus;
  receiptPath: string;
  receipt: CompletionReceipt;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function valueString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function isWithin(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return (
    relative === "" ||
    (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
  );
}

function safeRelativePath(value: string): boolean {
  if (value.length === 0 || value.includes("\0")) return false;
  if (/^(?:[A-Za-z]:[\\/]|[\\/]|\\\\)/.test(value)) return false;
  const normalized = value.replace(/\\/g, "/");
  return !normalized.split("/").some((part) => part === ".." || part === "");
}

function normalizedRepositoryPath(value: string): string {
  return value.replace(/\\/g, "/");
}

function parseFormalReceiptCommand(
  value: string,
): { suite: "exercise" | "diagnostic"; project: string; runContext: string } | null {
  const match = value.match(
    /^\s*(?:corepack\s+)?pnpm\s+run\s+training:web:exercise:with-receipt\s+--\s+--suite\s+(exercise|diagnostic)\s+--project\s+(training-chromium|training-mobile-chromium)(?:\s+--test-root\s+(?:"[^"]+"|\S+))?\s+--root\s+(?:"[^"]+"|\S+)\s+--run-context\s+([A-Za-z0-9_.-]+)\s*$/,
  );
  const suite = match?.[1];
  const project = match?.[2];
  const runContext = match?.[3];
  if (!suite || !project || !runContext || !FORMAL_PROJECTS.has(project)) return null;
  return {
    suite: suite as "exercise" | "diagnostic",
    project,
    runContext,
  };
}

function normalizedExecutionContext(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s_/-]+/g, "");
}

function executionContextMatches(workbookContext: string, receiptContext: string): boolean {
  const workbookValue = normalizedExecutionContext(workbookContext);
  const receiptValue = normalizedExecutionContext(receiptContext);
  if (workbookValue === receiptValue) return true;
  const aliases: Record<string, string[]> = {
    trainingwebexercise: ["localexercise", "ciexercise"],
    trainingwebdiagnosticinitial: ["diagnosticinitial"],
    trainingwebdiagnosticrepaired: ["diagnosticrepaired"],
  };
  return aliases[workbookValue]?.includes(receiptValue) ?? false;
}

function isDiagnosticInitialContext(value: string): boolean {
  return (
    normalizedExecutionContext(value) === "trainingwebdiagnosticinitial" ||
    value === "diagnostic-initial"
  );
}

function isDiagnosticRepairedContext(value: string): boolean {
  return (
    normalizedExecutionContext(value) === "trainingwebdiagnosticrepaired" ||
    value === "diagnostic-repaired"
  );
}

function isNaturalC09FailureContext(value: string): boolean {
  return /^(?:c09[-_ ]?)?(?:learner[-_ ]?)?(?:failure|failed)$/i.test(value.trim());
}

function isNaturalC09RepairedContext(value: string): boolean {
  return /^(?:c09[-_ ]?)?(?:learner[-_ ]?)?(?:repair|repaired|fixed)$/i.test(value.trim());
}

function isExpectedFailureContext(value: string): boolean {
  return /expected[-_ ]?failure/i.test(value);
}

function isCiContext(value: string): boolean {
  return /(?:^|[-_ ])ci(?:[-_ ]|$)/i.test(value.trim()) || /github[-_ ]?actions/i.test(value);
}

function isProvidedImplementationPath(value: string): boolean {
  const implementationPath = normalizedRepositoryPath(value);
  return (
    PROVIDED_TRAINING_CODE_PATHS.has(implementationPath) ||
    implementationPath === "training/playwright/exercises/training-exercise-starter.spec.ts" ||
    implementationPath.startsWith("training/playwright/baseline/") ||
    implementationPath.startsWith("training/playwright/failure-exercises/") ||
    implementationPath.startsWith("training/playwright/diagnostic-exercises/") ||
    implementationPath.startsWith("training/playwright/maintenance-exercises/")
  );
}

function isPlaywrightLearnerMapping(row: WorkbookRow): boolean {
  return (
    row.automation_decision === "Automate" &&
    row.test_layer === "Web E2E" &&
    row.tool === "Playwright"
  );
}

function isVerticalLearnerCase(workbook: WorkbookData): boolean {
  const row = workbook.mappings.get("TC-CART-101");
  const implementationPath = normalizedRepositoryPath(row?.implementation_path ?? "");
  return (
    row !== undefined &&
    workbook.learnerCaseIds.includes("TC-CART-101") &&
    workbook.playwrightLearnerCaseIds.includes("TC-CART-101") &&
    implementationPath.startsWith("training/playwright/") &&
    !isProvidedImplementationPath(implementationPath)
  );
}

function isProvidedCaseId(caseId: string): boolean {
  return PROVIDED_TRAINING_CASE_IDS.has(caseId) || caseId === PROVIDED_C10_CASE_ID;
}

function isProvidedAssetCase(executionCase: ExecutionCase): boolean {
  return isProvidedImplementationPath(executionCase.implementation_path ?? "");
}

function isRetryFailure(status: string): boolean {
  return ["failed", "timedOut", "interrupted"].includes(status);
}

function receiptTimestamp(receipt: ExecutionReceipt): number {
  const candidates = [receipt.run.finished_at, receipt.generated_at, receipt.run.started_at]
    .map((value) => (typeof value === "string" ? Date.parse(value) : Number.NaN))
    .filter((value) => Number.isFinite(value));
  return candidates.length > 0 ? Math.max(...candidates) : 0;
}

function isBlockedRun(run: Record<string, unknown>): boolean {
  const hasBlockedMarker = run.environment_status === "blocked" || run.blocked === true;
  return (
    hasBlockedMarker &&
    typeof run.blocked_reason === "string" &&
    run.blocked_reason.trim().length > 0
  );
}

function relativeEvidencePath(root: string, value: string): string | null {
  const normalized = value.replace(/\\/g, "/").trim();
  if (!safeRelativePath(normalized)) return null;
  const candidate = normalized.startsWith("evidence/")
    ? path.resolve(root, normalized)
    : path.resolve(root, "evidence", normalized);
  if (!isWithin(root, candidate)) return null;
  return candidate;
}

function isSafeFileReference(root: string, candidate: string): boolean {
  try {
    return isWithin(root, fs.realpathSync(candidate));
  } catch {
    return false;
  }
}

function addIssue(issues: Issue[], kind: IssueKind, message: string): void {
  issues.push({ kind, message });
}

function isUnavailableFileError(error: unknown): boolean {
  return (
    isRecord(error) &&
    typeof error.code === "string" &&
    ["ENOENT", "ENOTDIR", "EISDIR", "EACCES", "EPERM", "ELOOP", "ENAMETOOLONG", "EIO"].includes(
      error.code,
    )
  );
}

function readRegularFile(
  root: string,
  relativePath: string,
  issues: Issue[],
  missingKind: IssueKind,
): string | undefined {
  const candidate = path.resolve(root, relativePath);
  if (!isWithin(root, candidate)) {
    addIssue(issues, "failure", `Path is outside handoff-root: ${relativePath}`);
    return undefined;
  }
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(candidate);
  } catch {
    addIssue(issues, missingKind, `Required file is missing: ${relativePath}`);
    return undefined;
  }
  if (!stat.isFile()) {
    addIssue(issues, "failure", `Expected a regular file: ${relativePath}`);
    return undefined;
  }
  try {
    const real = fs.realpathSync(candidate);
    if (!isWithin(root, real)) {
      addIssue(issues, "failure", `Symlink escapes handoff-root: ${relativePath}`);
      return undefined;
    }
  } catch {
    addIssue(issues, "failure", `Cannot resolve file path: ${relativePath}`);
    return undefined;
  }
  try {
    return fs.readFileSync(candidate, "utf8");
  } catch (error) {
    if (!isUnavailableFileError(error)) throw error;
    addIssue(issues, missingKind, `Required file is unreadable: ${relativePath}`);
    return undefined;
  }
}

function listFiles(root: string, relativeDirectory: string, issues: Issue[]): string[] {
  const directory = path.resolve(root, relativeDirectory);
  if (!isWithin(root, directory)) {
    addIssue(issues, "failure", `Directory is outside handoff-root: ${relativeDirectory}`);
    return [];
  }
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(directory);
  } catch {
    return [];
  }
  if (!stat.isDirectory()) {
    addIssue(issues, "failure", `Expected a directory: ${relativeDirectory}`);
    return [];
  }

  const result: string[] = [];
  const visitedDirectories = new Set<string>();
  const activeDirectories = new Set<string>();
  const visit = (current: string): void => {
    let realCurrent: string;
    try {
      realCurrent = fs.realpathSync(current);
    } catch {
      addIssue(issues, "failure", `Cannot resolve directory: ${path.relative(root, current)}`);
      return;
    }
    if (!isWithin(root, realCurrent)) {
      addIssue(issues, "failure", `Symlink escapes handoff-root: ${path.relative(root, current)}`);
      return;
    }
    if (activeDirectories.has(realCurrent)) {
      addIssue(
        issues,
        "failure",
        `Symlink cycle detected in handoff-root: ${path.relative(root, current)}`,
      );
      return;
    }
    if (visitedDirectories.has(realCurrent)) return;
    visitedDirectories.add(realCurrent);
    activeDirectories.add(realCurrent);
    try {
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const child = path.join(current, entry.name);
        if (entry.isSymbolicLink()) {
          let realChild: string;
          try {
            realChild = fs.realpathSync(child);
          } catch {
            addIssue(
              issues,
              "failure",
              `Broken symlink in handoff-root: ${path.relative(root, child)}`,
            );
            continue;
          }
          if (!isWithin(root, realChild)) {
            addIssue(
              issues,
              "failure",
              `Symlink escapes handoff-root: ${path.relative(root, child)}`,
            );
            continue;
          }
          if (fs.statSync(realChild).isDirectory()) visit(realChild);
          else result.push(path.relative(root, child));
        } else if (entry.isDirectory()) {
          visit(child);
        } else if (entry.isFile()) {
          result.push(path.relative(root, child));
        } else {
          addIssue(issues, "failure", `Unsupported file type: ${path.relative(root, child)}`);
        }
      }
    } finally {
      activeDirectories.delete(realCurrent);
    }
  };
  visit(directory);
  return result;
}

function rowsFromCsv(root: string, filename: WorkbookFilename, issues: Issue[]): WorkbookRow[] {
  const text = readRegularFile(root, path.join("workbook", filename), issues, "incomplete");
  if (text === undefined) return [];
  let rows: string[][];
  try {
    rows = parseCsv(text, filename);
  } catch (error) {
    addIssue(issues, "failure", `${filename} is not valid CSV: ${String(error)}`);
    return [];
  }
  const expected = WORKBOOK_HEADERS[filename];
  const header = rows[0] ?? [];
  if (
    header.length !== expected.length ||
    header.some((value, index) => value !== expected[index])
  ) {
    addIssue(issues, "failure", `${filename} header does not match the canonical schema`);
    return [];
  }
  if (rows.length < 2) {
    addIssue(issues, "incomplete", `${filename} has no data row`);
    return [];
  }
  const dataRows: WorkbookRow[] = [];
  for (const [index, row] of rows.slice(1).entries()) {
    if (row.length !== expected.length) {
      addIssue(issues, "failure", `${filename} row ${index + 2} has an invalid column count`);
      continue;
    }
    const record: WorkbookRow = {};
    expected.forEach((column, columnIndex) => {
      record[column] = row[columnIndex] ?? "";
    });
    dataRows.push(record);
  }
  return dataRows;
}

function validateWorkbook(root: string, issues: Issue[]): WorkbookData {
  const tables: Record<string, WorkbookRow[]> = {};
  for (const filename of Object.keys(WORKBOOK_HEADERS) as (keyof typeof WORKBOOK_HEADERS)[]) {
    tables[filename] = rowsFromCsv(root, filename, issues);
  }

  const targetIds = new Set<string>();
  const riskIds = new Set<string>();
  const testCaseIds = new Set<string>();
  for (const row of tables["01_target-risk.csv"] ?? []) {
    for (const field of ["target_id", "risk_id"] as const) {
      const value = row[field] ?? "";
      if (!ID_PATTERNS[field].test(value))
        addIssue(issues, "failure", `Invalid ${field}: ${value}`);
      const set = field === "target_id" ? targetIds : riskIds;
      if (set.has(value)) addIssue(issues, "failure", `Duplicate ${field}: ${value}`);
      set.add(value);
    }
    if (!(row.risk_description ?? "").trim())
      addIssue(issues, "incomplete", `Risk description is empty: ${row.risk_id}`);
  }

  const testCases = new Map<string, WorkbookRow>();
  for (const row of tables["02_test-cases.csv"] ?? []) {
    const testCaseId = row.test_case_id ?? "";
    if (!ID_PATTERNS.test_case_id.test(testCaseId))
      addIssue(issues, "failure", `Invalid test_case_id: ${testCaseId}`);
    if (testCaseId === PROVIDED_C10_CASE_ID)
      addIssue(issues, "failure", `Reserved C10 test_case_id in product Case table: ${testCaseId}`);
    if (testCaseIds.has(testCaseId))
      addIssue(issues, "failure", `Duplicate test_case_id: ${testCaseId}`);
    testCaseIds.add(testCaseId);
    if (!riskIds.has(row.risk_id ?? ""))
      addIssue(issues, "failure", `Unknown risk_id for ${testCaseId}: ${row.risk_id ?? ""}`);
    for (const field of ["test_condition", "precondition", "expected_result"] as const) {
      if (!(row[field] ?? "").trim())
        addIssue(issues, "incomplete", `${testCaseId} is missing ${field}`);
    }
    testCases.set(testCaseId, row);
  }

  const mappings = new Map<string, WorkbookRow>();
  const providedCaseIds = new Set([
    ...CANONICAL_SAMPLE_CASE_IDS,
    ...PROVIDED_TRAINING_CASE_IDS,
    PROVIDED_C10_CASE_ID,
  ]);
  const learnerCaseIds: string[] = [];
  const playwrightLearnerCaseIds: string[] = [];
  const nonUiAutomateCaseIds: string[] = [];
  for (const row of tables["03_automation-mapping.csv"] ?? []) {
    const testCaseId = row.test_case_id ?? "";
    const decision = row.automation_decision ?? "";
    const implementationPath = row.implementation_path ?? "";
    if (!testCases.has(testCaseId))
      addIssue(issues, "failure", `Unknown test_case_id in automation mapping: ${testCaseId}`);
    if (!(WORKBOOK_AUTOMATION_DECISIONS as readonly string[]).includes(decision))
      addIssue(issues, "failure", `Invalid automation_decision for ${testCaseId}: ${decision}`);
    const testLayer = row.test_layer ?? "";
    const tool = row.tool ?? "";
    if (testLayer && !(WORKBOOK_TEST_LAYERS as readonly string[]).includes(testLayer))
      addIssue(issues, "failure", `Invalid test_layer for ${testCaseId}: ${testLayer}`);
    if (tool && !(WORKBOOK_TOOLS as readonly string[]).includes(tool))
      addIssue(issues, "failure", `Invalid tool for ${testCaseId}: ${tool}`);
    if (decision === "Automate" && (!testLayer || !tool))
      addIssue(
        issues,
        "failure",
        `Automate mapping requires test_layer and tool for ${testCaseId}`,
      );
    if (!safeRelativePath(implementationPath) && implementationPath !== "")
      addIssue(
        issues,
        "failure",
        `Unsafe implementation_path for ${testCaseId}: ${implementationPath}`,
      );
    if ((decision === "Later" || decision === "Do not automate") && implementationPath !== "")
      addIssue(
        issues,
        "failure",
        `implementation_path must be empty for ${testCaseId}: ${decision}`,
      );
    if (decision === "Automate") {
      // Canonical sample IDs are distributed reference rows, not learner-owned
      // Cases. They may remain Automate rows with an empty path, but assigning
      // an implementation path to one is an explicit ID-boundary error. A
      // newly added learner Case remains in the completion set even before its
      // implementation path is filled in.
      if (providedCaseIds.has(testCaseId)) {
        if (implementationPath !== "")
          addIssue(
            issues,
            "failure",
            CANONICAL_SAMPLE_CASE_IDS.has(testCaseId)
              ? `Canonical sample Case must keep implementation_path empty; use a learner ID instead: ${testCaseId}`
              : `Provided Training Case must keep implementation_path empty; use a learner ID instead: ${testCaseId}`,
          );
      } else {
        learnerCaseIds.push(testCaseId);
        if (isPlaywrightLearnerMapping(row)) playwrightLearnerCaseIds.push(testCaseId);
        else nonUiAutomateCaseIds.push(testCaseId);
        if (isProvidedImplementationPath(implementationPath))
          addIssue(
            issues,
            "failure",
            `Provided starter/baseline code cannot be a learner implementation: ${testCaseId}`,
          );
      }
    }
    if (mappings.has(testCaseId))
      addIssue(issues, "failure", `Duplicate automation mapping: ${testCaseId}`);
    mappings.set(testCaseId, row);
  }

  const contexts = new Set<string>();
  for (const row of tables["04_execution-improvement.csv"] ?? []) {
    const testCaseId = row.test_case_id ?? "";
    const context = (row.run_context ?? "").trim();
    const result = row.result ?? "";
    const key = `${testCaseId}\u0000${context}`;
    if (!testCases.has(testCaseId) && !isProvidedC10Execution(testCaseId, context))
      addIssue(issues, "failure", `Unknown test_case_id in execution table: ${testCaseId}`);
    if (!context) addIssue(issues, "incomplete", `run_context is empty for ${testCaseId}`);
    if (contexts.has(key))
      addIssue(issues, "failure", `Duplicate execution context: ${testCaseId}/${context}`);
    contexts.add(key);
    if (!new Set(["Pass", "Fail", "Not run"]).has(result))
      addIssue(issues, "failure", `Invalid execution result for ${testCaseId}: ${result}`);
    if (result === "Not run") {
      for (const field of [
        "evidence",
        "failure_category",
        "cause",
        "action",
        "improvement",
      ] as const) {
        if ((row[field] ?? "").trim())
          addIssue(issues, "failure", `Not run row has ${field}: ${testCaseId}/${context}`);
      }
    }
    if (result === "Pass" && (row.failure_category ?? "").trim())
      addIssue(
        issues,
        "failure",
        `Pass row has failure_category in execution table: ${testCaseId}/${context}`,
      );
    if (result === "Pass" && !(row.evidence ?? "").trim())
      addIssue(issues, "incomplete", `Pass row has no evidence: ${testCaseId}/${context}`);
    if (result === "Fail") {
      for (const field of ["evidence", "failure_category", "cause", "action"] as const) {
        if (!(row[field] ?? "").trim())
          addIssue(issues, "incomplete", `Fail row has no ${field}: ${testCaseId}/${context}`);
      }
    }
    const evidence = (row.evidence ?? "").trim();
    if (
      evidence &&
      relativeEvidencePath(root, evidence) === null &&
      !/^https?:\/\//i.test(evidence)
    )
      addIssue(issues, "failure", `Unsafe execution evidence reference: ${evidence}`);
  }

  const implementationToCaseIds = new Map<string, string[]>();
  for (const [caseId, row] of mappings.entries()) {
    if (!isPlaywrightLearnerMapping(row) || !playwrightLearnerCaseIds.includes(caseId)) continue;
    if (!row.implementation_path) continue;
    const implementationPath = normalizedRepositoryPath(row.implementation_path);
    const caseIds = implementationToCaseIds.get(implementationPath) ?? [];
    caseIds.push(caseId);
    implementationToCaseIds.set(implementationPath, caseIds);
  }

  return {
    tables,
    testCases,
    mappings,
    learnerCaseIds,
    playwrightLearnerCaseIds,
    nonUiAutomateCaseIds,
    executionRows: tables["04_execution-improvement.csv"] ?? [],
    implementationToCaseIds,
  };
}

function learnerCodeDigest(root: string, repositoryPath: string): string | undefined {
  if (!safeRelativePath(repositoryPath)) return undefined;
  const codeRoot = path.resolve(root, "code");
  try {
    const file = fs.realpathSync(path.resolve(codeRoot, normalizedRepositoryPath(repositoryPath)));
    if (!isWithin(codeRoot, file) || !fs.statSync(file).isFile()) return undefined;
    return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  } catch (error) {
    if (!isUnavailableFileError(error)) throw error;
    return undefined;
  }
}

function validateShaFields(record: Record<string, unknown>, issues: Issue[], prefix: string): void {
  if ("source_sha" in record || "sourceSha" in record || "resolvedSourceSha" in record) {
    addIssue(issues, "failure", `${prefix} uses an unscoped source SHA field`);
  }
  for (const field of SHA_FIELDS) {
    const value = record[field];
    if (value !== undefined && (typeof value !== "string" || !/^[0-9a-f]{40}$/.test(value)))
      addIssue(issues, "failure", `${prefix}.${field} must be a 40-character lowercase SHA`);
  }
}

function validateEvidenceReferences(
  root: string,
  values: unknown,
  issues: Issue[],
  prefix: string,
): string[] {
  if (!Array.isArray(values)) {
    addIssue(issues, "failure", `${prefix} must be an array`);
    return [];
  }
  const result: string[] = [];
  for (const value of values) {
    if (typeof value !== "string" || !value.trim()) {
      addIssue(issues, "failure", `${prefix} contains an invalid Evidence reference`);
      continue;
    }
    const candidate = relativeEvidencePath(root, value);
    if (candidate === null) {
      addIssue(issues, "failure", `${prefix} contains an unsafe Evidence reference: ${value}`);
      continue;
    }
    if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
      addIssue(issues, "incomplete", `${prefix} points to a missing Evidence file: ${value}`);
      continue;
    }
    if (!isSafeFileReference(root, candidate)) {
      addIssue(
        issues,
        "failure",
        `${prefix} points outside handoff-root through a symlink: ${value}`,
      );
      continue;
    }
    result.push(value);
  }
  return result;
}

function validateRetry(
  root: string,
  value: unknown,
  issues: Issue[],
  prefix: string,
): ExecutionCase["retries"][number] | null {
  if (!isRecord(value)) {
    addIssue(issues, "failure", `${prefix} must be an object`);
    return null;
  }
  if ("exit_code" in value || "process_exit_code" in value)
    addIssue(issues, "failure", `${prefix} must not contain a process exit code`);
  const retryIndex = value.retry_index;
  const status = value.status;
  if (typeof retryIndex !== "number" || !Number.isInteger(retryIndex) || retryIndex < 0)
    addIssue(issues, "failure", `${prefix}.retry_index must be a non-negative integer`);
  if (typeof status !== "string" || !PLAYWRIGHT_STATUSES.has(status))
    addIssue(issues, "failure", `${prefix}.status is invalid`);
  const duration = value.duration_ms;
  if (duration !== undefined && (typeof duration !== "number" || duration < 0))
    addIssue(issues, "failure", `${prefix}.duration_ms is invalid`);
  const evidence = validateEvidenceReferences(root, value.evidence, issues, `${prefix}.evidence`);
  return {
    retry_index: typeof retryIndex === "number" ? retryIndex : 0,
    status: typeof status === "string" ? status : "not-run",
    ...(typeof duration === "number" ? { duration_ms: duration } : {}),
    ...(typeof value.error === "string" ? { error: value.error } : {}),
    evidence,
  };
}

function validateReceipt(
  root: string,
  relativePath: string,
  value: unknown,
  workbook: WorkbookData,
  issues: Issue[],
): ExecutionReceipt | null {
  if (!isRecord(value)) {
    addIssue(issues, "failure", `${relativePath} must contain an object`);
    return null;
  }
  if (value.kind !== "execution-receipt")
    addIssue(issues, "failure", `${relativePath} is not an execution Receipt`);
  if (value.schema_version !== 1)
    addIssue(issues, "failure", `${relativePath} has an unsupported schema_version`);
  if (value.generated_at !== undefined && typeof value.generated_at !== "string")
    addIssue(issues, "failure", `${relativePath}.generated_at must be a string`);
  if (value.generated_at === undefined)
    addIssue(issues, "failure", `${relativePath}.generated_at is required`);
  if (!isRecord(value.run)) {
    addIssue(issues, "failure", `${relativePath}.run must be an object`);
    return null;
  }
  const run = value.run;
  const runContext = valueString(run.run_context) ?? "";
  const diagnosticReceipt =
    isDiagnosticInitialContext(runContext) || isDiagnosticRepairedContext(runContext);
  const command = valueString(run.command);
  const commandParts = command ? parseFormalReceiptCommand(command) : null;
  if (!command) addIssue(issues, "failure", `${relativePath}.run.command is required`);
  else if (!commandParts)
    addIssue(issues, "failure", `${relativePath}.run.command is not the formal Receipt entrypoint`);
  if (run.producer !== FORMAL_RECEIPT_PRODUCER)
    addIssue(issues, "failure", `${relativePath}.run.producer is not the formal Receipt producer`);
  if (typeof run.exit_code !== "number" && run.exit_code !== null)
    addIssue(issues, "failure", `${relativePath}.run.exit_code must be a number or null`);
  for (const field of ["started_at", "finished_at", "run_context"] as const) {
    if (typeof run[field] !== "string" || !run[field].trim())
      addIssue(issues, "failure", `${relativePath}.run.${field} is required`);
    else if (field !== "run_context" && !Number.isFinite(Date.parse(run[field])))
      addIssue(issues, "failure", `${relativePath}.run.${field} must be a valid timestamp`);
  }
  if (run.blocked !== undefined && typeof run.blocked !== "boolean")
    addIssue(issues, "failure", `${relativePath}.run.blocked must be a boolean`);
  if (typeof run.project !== "string" || !run.project.trim())
    addIssue(issues, "failure", `${relativePath}.run.project is required`);
  else if (!FORMAL_PROJECTS.has(run.project))
    addIssue(issues, "failure", `${relativePath}.run.project is not a Training Playwright project`);
  if (commandParts && commandParts.project !== run.project)
    addIssue(issues, "failure", `${relativePath}.run.project does not match the formal command`);
  if (commandParts && commandParts.runContext !== run.run_context)
    addIssue(
      issues,
      "failure",
      `${relativePath}.run.run_context does not match the formal command`,
    );
  if (
    commandParts &&
    (commandParts.suite === "diagnostic") !==
      (isDiagnosticInitialContext(runContext) || isDiagnosticRepairedContext(runContext))
  )
    addIssue(issues, "failure", `${relativePath}.run suite does not match its run_context`);
  if (!isRecord(run.environment))
    addIssue(issues, "failure", `${relativePath}.run.environment is required`);
  if (
    run.environment_status !== undefined &&
    !["available", "blocked"].includes(String(run.environment_status))
  )
    addIssue(issues, "failure", `${relativePath}.run.environment_status is invalid`);
  if (run.blocked_reason !== undefined && typeof run.blocked_reason !== "string")
    addIssue(issues, "failure", `${relativePath}.run.blocked_reason must be a string`);
  if (
    (run.environment_status === "blocked" || run.blocked === true) &&
    (typeof run.blocked_reason !== "string" || !run.blocked_reason.trim())
  )
    addIssue(issues, "failure", `${relativePath}.run.blocked_reason is required for a blocked run`);
  validateShaFields(run, issues, `${relativePath}.run`);
  if (!Array.isArray(value.cases)) {
    addIssue(issues, "failure", `${relativePath}.cases must be an array`);
    return null;
  }
  const cases: ExecutionCase[] = [];
  for (const [index, rawCase] of value.cases.entries()) {
    const prefix = `${relativePath}.cases[${index}]`;
    if (!isRecord(rawCase)) {
      addIssue(issues, "failure", `${prefix} must be an object`);
      continue;
    }
    if ("exit_code" in rawCase || "process_exit_code" in rawCase)
      addIssue(issues, "failure", `${prefix} must not contain a process exit code`);
    let caseId = rawCase.case_id;
    if (caseId !== null && (typeof caseId !== "string" || !ID_PATTERNS.test_case_id.test(caseId)))
      addIssue(issues, "failure", `${prefix}.case_id is invalid`);
    const status = rawCase.status;
    if (typeof status !== "string" || !PLAYWRIGHT_STATUSES.has(status))
      addIssue(issues, "failure", `${prefix}.status is invalid`);
    const result = rawCase.result;
    if (typeof result !== "string" || !PLAYWRIGHT_STATUSES.has(result))
      addIssue(issues, "failure", `${prefix}.result is invalid`);
    if (typeof status === "string" && typeof result === "string" && status !== result)
      addIssue(issues, "failure", `${prefix}.result does not match status`);
    const title = valueString(rawCase.title) ?? "";
    if (!title) addIssue(issues, "incomplete", `${prefix}.title is missing`);
    const digest = rawCase.code_digest;
    if (digest !== null && (typeof digest !== "string" || !/^[0-9a-f]{64}$/.test(digest)))
      addIssue(issues, "failure", `${prefix}.code_digest is invalid`);
    const implementationPath = rawCase.implementation_path;
    if (
      implementationPath !== undefined &&
      (typeof implementationPath !== "string" || !safeRelativePath(implementationPath))
    )
      addIssue(issues, "failure", `${prefix}.implementation_path is unsafe`);
    let codeDigests: Record<string, string> | undefined;
    if (rawCase.code_digests !== undefined) {
      if (!isRecord(rawCase.code_digests)) {
        addIssue(issues, "failure", `${prefix}.code_digests must be an object`);
      } else {
        codeDigests = {};
        for (const [codePath, codeDigest] of Object.entries(rawCase.code_digests)) {
          const normalizedPath = normalizedRepositoryPath(codePath);
          if (
            !safeRelativePath(normalizedPath) ||
            !normalizedPath.startsWith("training/playwright/") ||
            isProvidedImplementationPath(normalizedPath) ||
            typeof codeDigest !== "string" ||
            !CODE_DIGEST.test(codeDigest)
          ) {
            addIssue(issues, "failure", `${prefix}.code_digests contains an unsafe entry`);
            continue;
          }
          codeDigests[normalizedPath] = codeDigest;
        }
      }
    }
    if (caseId === null && typeof implementationPath === "string") {
      const mappedCaseIds = workbook.implementationToCaseIds.get(
        normalizedRepositoryPath(implementationPath),
      );
      if (mappedCaseIds?.length === 1) caseId = mappedCaseIds[0];
      else if (mappedCaseIds && mappedCaseIds.length > 1)
        addIssue(issues, "failure", `${prefix}.implementation_path maps to multiple learner Cases`);
    }
    if (typeof caseId === "string" && typeof implementationPath === "string") {
      const mapping = workbook.mappings.get(caseId);
      if (
        mapping !== undefined &&
        normalizedRepositoryPath(mapping.implementation_path ?? "") !==
          normalizedRepositoryPath(implementationPath)
      )
        if (!diagnosticReceipt)
          addIssue(
            issues,
            "failure",
            `${prefix}.implementation_path does not match Workbook mapping`,
          );
    }
    const evidence = validateEvidenceReferences(
      root,
      rawCase.evidence,
      issues,
      `${prefix}.evidence`,
    );
    const retries: ExecutionCase["retries"] = [];
    if (rawCase.retries === undefined) {
      addIssue(issues, "incomplete", `${prefix}.retries is required`);
    } else {
      if (!Array.isArray(rawCase.retries))
        addIssue(issues, "failure", `${prefix}.retries must be an array`);
      else {
        rawCase.retries.forEach((retry, retryIndex) => {
          const parsed = validateRetry(root, retry, issues, `${prefix}.retries[${retryIndex}]`);
          if (parsed) retries.push(parsed);
        });
        const retryIndexes = retries.map((retry) => retry.retry_index);
        if (
          new Set(retryIndexes).size !== retryIndexes.length ||
          retryIndexes.some((retryIndex, index) => retryIndex !== index)
        )
          addIssue(
            issues,
            "failure",
            `${prefix}.retries must use unique sequential retry_index values`,
          );
      }
    }
    if (typeof caseId === "string" && workbook.playwrightLearnerCaseIds.includes(caseId)) {
      if (typeof implementationPath !== "string" || !implementationPath)
        addIssue(
          issues,
          "incomplete",
          `${prefix}.implementation_path is required for learner Case ${caseId}`,
        );
      if (typeof digest !== "string")
        addIssue(
          issues,
          "incomplete",
          `${prefix}.code_digest is required for learner Case ${caseId}`,
        );
    }
    if (
      typeof digest === "string" &&
      typeof implementationPath === "string" &&
      typeof caseId === "string" &&
      workbook.playwrightLearnerCaseIds.includes(caseId) &&
      !diagnosticReceipt
    ) {
      const codePath = path.resolve(root, "code", implementationPath);
      if (!isWithin(root, codePath))
        addIssue(issues, "failure", `${prefix}.implementation_path escapes handoff-root`);
      else if (!fs.existsSync(codePath))
        addIssue(
          issues,
          "incomplete",
          `${prefix}.implementation_path is missing from code/: ${implementationPath}`,
        );
      // The digest identifies the source used for that historical execution.
      // Current-code matching is checked after all Receipts are loaded so an
      // older Receipt remains valid after a later learner improvement.
    }
    cases.push({
      case_id: typeof caseId === "string" ? caseId : null,
      title,
      ...(typeof rawCase.track === "string" ? { track: rawCase.track } : {}),
      status: typeof status === "string" ? status : "not-run",
      ...(typeof result === "string" ? { result } : {}),
      code_digest: typeof digest === "string" ? digest : null,
      ...(codeDigests ? { code_digests: codeDigests } : {}),
      ...(typeof implementationPath === "string"
        ? { implementation_path: implementationPath }
        : {}),
      evidence,
      retries,
    });
  }
  return {
    schema_version: typeof value.schema_version === "number" ? value.schema_version : 0,
    kind: typeof value.kind === "string" ? value.kind : "",
    ...(typeof value.generated_at === "string" ? { generated_at: value.generated_at } : {}),
    run,
    cases,
  };
}

function calledIdentifier(expression: ts.Expression): string | undefined {
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isCallExpression(expression)) return calledIdentifier(expression.expression);
  if (ts.isPropertyAccessExpression(expression)) return calledIdentifier(expression.expression);
  if (ts.isElementAccessExpression(expression)) return calledIdentifier(expression.expression);
  return undefined;
}

const EXPECT_MATCHER_MODIFIERS = new Set(["not", "resolves", "rejects"]);

function expectMatcherCall(subject: ts.CallExpression): ts.CallExpression | undefined {
  let receiver: ts.Node = subject;
  while (
    ts.isParenthesizedExpression(receiver.parent) ||
    (ts.isPropertyAccessExpression(receiver.parent) &&
      EXPECT_MATCHER_MODIFIERS.has(receiver.parent.name.text))
  )
    receiver = receiver.parent;
  const member = receiver.parent;
  if (
    !(ts.isPropertyAccessExpression(member) || ts.isElementAccessExpression(member)) ||
    member.expression !== receiver
  )
    return undefined;
  const name = ts.isPropertyAccessExpression(member)
    ? member.name.text
    : ts.isStringLiteralLike(member.argumentExpression)
      ? member.argumentExpression.text
      : "";
  // Matchers can have custom names, but Object methods and modifier objects are not matchers.
  if (!name || EXPECT_MATCHER_MODIFIERS.has(name) || Object.hasOwn(Object.prototype, name))
    return undefined;
  const call = member.parent;
  return ts.isCallExpression(call) && call.expression === member ? call : undefined;
}

function learnerCodeSignals(
  source: string,
  fileName: string,
  caseId: string,
  implementationCaseCount: number,
): {
  hasReset: boolean;
  hasAssertion: boolean;
  meaninglessAssertion: boolean;
} {
  const scriptKind = /\.tsx?$/i.test(fileName)
    ? ts.ScriptKind.TSX
    : /\.jsx?$/i.test(fileName)
      ? ts.ScriptKind.JSX
      : ts.ScriptKind.Unknown;
  const sourceFile = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    scriptKind,
  );
  const signals = { hasReset: false, hasAssertion: false, meaninglessAssertion: false };
  const testBodies: ts.Node[] = [];
  let matchingBody: ts.Node | undefined;
  const findTestBodies = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "test"
    ) {
      const title = node.arguments[0];
      const callback = node.arguments.at(-1);
      let body: ts.Node | undefined;
      if (callback && ts.isArrowFunction(callback)) body = callback.body;
      else if (callback && ts.isFunctionExpression(callback)) body = callback.body;
      if (body) {
        testBodies.push(body);
        let titleText: string | undefined;
        if (title && ts.isStringLiteral(title)) titleText = title.text;
        else if (title && ts.isNoSubstitutionTemplateLiteral(title)) titleText = title.text;
        if (titleText?.includes(caseId)) matchingBody = body;
      }
    }
    ts.forEachChild(node, findTestBodies);
  };
  findTestBodies(sourceFile);
  const body =
    matchingBody ??
    (implementationCaseCount === 1 && testBodies.length === 1 ? testBodies[0] : undefined);
  if (!body) return signals;

  const literalValue = (
    node: ts.Expression | undefined,
  ): string | number | boolean | null | undefined => {
    if (!node) return undefined;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
    if (ts.isNumericLiteral(node)) return Number(node.text);
    if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (node.kind === ts.SyntaxKind.NullKeyword) return null;
    return undefined;
  };
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const name = calledIdentifier(node.expression);
      if (name === "resetScenario") signals.hasReset = true;
      const isExpect =
        name === "expect" &&
        (ts.isIdentifier(node.expression) ||
          (ts.isPropertyAccessExpression(node.expression) &&
            ["soft", "poll"].includes(node.expression.name.text)));
      if (isExpect || name === "assert") {
        // Creating an expectation or reading a matcher does not run an assertion.
        const matcherCall = isExpect ? expectMatcherCall(node) : undefined;
        signals.hasAssertion ||= name === "assert" || matcherCall !== undefined;
        const firstArgument = node.arguments[0];
        if (
          firstArgument?.kind === ts.SyntaxKind.TrueKeyword ||
          firstArgument?.kind === ts.SyntaxKind.FalseKeyword
        ) {
          signals.meaninglessAssertion = true;
        }
        if (matcherCall) {
          const subject = literalValue(firstArgument);
          const expected = literalValue(matcherCall.arguments[0]);
          if (subject !== undefined && expected !== undefined && subject === expected)
            signals.meaninglessAssertion = true;
        }
        if (name === "assert" && node.arguments.length >= 2) {
          const subject = literalValue(node.arguments[0]);
          const expected = literalValue(node.arguments[1]);
          if (subject !== undefined && expected !== undefined && subject === expected)
            signals.meaninglessAssertion = true;
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
  return signals;
}

function checkLearnerCode(root: string, workbook: WorkbookData, issues: Issue[]): Set<string> {
  const executedCandidates = new Set<string>();
  if (workbook.learnerCaseIds.length === 0)
    addIssue(issues, "incomplete", "Workbook has no learner-owned Automate Case");
  if (!isVerticalLearnerCase(workbook))
    addIssue(
      issues,
      "incomplete",
      "TC-CART-101 must itself be an Automate/Web E2E/Playwright learner-owned Case",
    );
  if (workbook.playwrightLearnerCaseIds.length === 0)
    addIssue(
      issues,
      "incomplete",
      "Common Completion requires at least one Web E2E Playwright Case",
    );
  for (const caseId of workbook.playwrightLearnerCaseIds) {
    const mapping = workbook.mappings.get(caseId);
    const implementationPath = mapping?.implementation_path ?? "";
    if (!implementationPath) {
      addIssue(issues, "incomplete", `${caseId} learner Case has no implementation_path`);
      continue;
    }
    const source = readRegularFile(
      root,
      path.join("code", implementationPath),
      issues,
      "incomplete",
    );
    if (source === undefined) continue;
    const { hasReset, hasAssertion, meaninglessAssertion } = learnerCodeSignals(
      source,
      implementationPath,
      caseId,
      workbook.implementationToCaseIds.get(normalizedRepositoryPath(implementationPath))?.length ??
        1,
    );
    if (!hasReset)
      addIssue(issues, "incomplete", `${caseId} learner code has no explicit resetScenario call`);
    if (!hasAssertion) addIssue(issues, "incomplete", `${caseId} learner code has no Assertion`);
    if (meaninglessAssertion)
      addIssue(issues, "failure", `${caseId} learner code uses a meaningless literal Assertion`);
    if (hasReset && hasAssertion && !meaninglessAssertion) executedCandidates.add(caseId);
  }
  return executedCandidates;
}

function validateProvidedCodeBoundary(root: string, issues: Issue[]): void {
  for (const relativePath of listFiles(root, "code", issues)) {
    const repositoryPath = normalizedRepositoryPath(relativePath).replace(/^code\//, "");
    if (isProvidedImplementationPath(repositoryPath))
      addIssue(
        issues,
        "failure",
        `Provided Training code must not be learner-owned code: ${repositoryPath}`,
      );
  }
}

function validateLearnerWebProjects(
  root: string,
  workbook: WorkbookData,
  receipts: ExecutionReceipt[],
  issues: Issue[],
): boolean {
  const learnerCaseIds = new Set(workbook.playwrightLearnerCaseIds);
  const latest = new Map<string, ReceiptCaseMatch>();
  for (const [receiptIndex, receipt] of receipts.entries()) {
    const runContext = valueString(receipt.run.run_context) ?? "";
    if (
      isExpectedFailureContext(runContext) ||
      isDiagnosticInitialContext(runContext) ||
      isDiagnosticRepairedContext(runContext) ||
      isNaturalC09FailureContext(runContext) ||
      isNaturalC09RepairedContext(runContext) ||
      isBlockedRun(receipt.run)
    )
      continue;
    const project = valueString(receipt.run.project);
    if (project !== "training-chromium" && project !== "training-mobile-chromium") continue;
    for (const [caseIndex, executionCase] of receipt.cases.entries()) {
      const caseId = executionCase.case_id;
      if (!caseId || !learnerCaseIds.has(caseId)) continue;
      const key = `${caseId}\u0000${project}`;
      const match = { receipt, executionCase, receiptIndex, caseIndex };
      const current = latest.get(key);
      if (
        !current ||
        receiptTimestamp(receipt) > receiptTimestamp(current.receipt) ||
        (receiptTimestamp(receipt) === receiptTimestamp(current.receipt) &&
          receiptIndex > current.receiptIndex)
      )
        latest.set(key, match);
    }
  }

  let complete = true;
  if (workbook.playwrightLearnerCaseIds.length === 0) {
    addIssue(issues, "not-run", "C07 requires at least one learner Web E2E Playwright Case");
    return false;
  }

  const isCleanMatch = (match: ReceiptCaseMatch | undefined, mappedPath: string): boolean => {
    if (!match || !mappedPath) return false;
    return (
      match.executionCase.status === "passed" &&
      match.receipt.run.exit_code === 0 &&
      match.executionCase.retries.every((retry) => !isRetryFailure(retry.status)) &&
      match.executionCase.evidence.length > 0 &&
      normalizedRepositoryPath(match.executionCase.implementation_path ?? "") === mappedPath
    );
  };

  for (const caseId of workbook.playwrightLearnerCaseIds) {
    const mappedPath = normalizedRepositoryPath(
      workbook.mappings.get(caseId)?.implementation_path ?? "",
    );
    if (!mappedPath) {
      complete = false;
      continue;
    }
    const desktopMatch = latest.get(`${caseId}\u0000training-chromium`);
    if (!desktopMatch) {
      addIssue(
        issues,
        "not-run",
        `C07 requires a successful training-chromium execution for ${caseId}`,
      );
      complete = false;
    } else if (!isCleanMatch(desktopMatch, mappedPath)) {
      addIssue(
        issues,
        desktopMatch.executionCase.status === "failed" || desktopMatch.receipt.run.exit_code !== 0
          ? "failure"
          : "incomplete",
        `C07 training-chromium execution is not a clean learner run for ${caseId}`,
      );
      complete = false;
    }
  }

  const mobileMatches = workbook.playwrightLearnerCaseIds
    .map((caseId) => latest.get(`${caseId}\u0000training-mobile-chromium`))
    .filter((match): match is ReceiptCaseMatch => match !== undefined);
  const mobileSuccessful = mobileMatches.some((match) => {
    const caseId = match.executionCase.case_id ?? "";
    const mappedPath = normalizedRepositoryPath(
      workbook.mappings.get(caseId)?.implementation_path ?? "",
    );
    return isCleanMatch(match, mappedPath);
  });
  if (!mobileSuccessful) {
    addIssue(
      issues,
      mobileMatches.some(
        (match) => match.executionCase.status === "failed" || match.receipt.run.exit_code !== 0,
      )
        ? "failure"
        : "not-run",
      "C07 requires at least one successful training-mobile-chromium execution for a learner Playwright Case",
    );
    complete = false;
  }
  return complete;
}

function validateSelfChecks(root: string, mode: CompletionMode, issues: Issue[]): boolean {
  const required =
    mode === "common"
      ? COMMON_SELF_CHECK_LESSONS
      : [...COMMON_SELF_CHECK_LESSONS, ...PART2_SELF_CHECK_LESSONS];
  let complete = true;
  for (const lessonId of required) {
    const relativePath = path.join("self-check", `${lessonId}.md`);
    const text = readRegularFile(root, relativePath, issues, "incomplete");
    if (text === undefined) {
      complete = false;
      continue;
    }
    if (!text.trim()) {
      addIssue(issues, "incomplete", `Self-check is empty: ${relativePath}`);
      complete = false;
    }
  }
  return complete;
}

type ReceiptCaseMatch = {
  receipt: ExecutionReceipt;
  executionCase: ExecutionCase;
  receiptIndex: number;
  caseIndex: number;
};

function latestReceiptCaseMatch(
  receipts: ExecutionReceipt[],
  caseId: string,
  context: string,
): ReceiptCaseMatch | undefined {
  const matches: ReceiptCaseMatch[] = [];
  receipts.forEach((receipt, receiptIndex) => {
    const receiptContext = valueString(receipt.run.run_context) ?? "";
    if (!executionContextMatches(context, receiptContext)) return;
    receipt.cases.forEach((executionCase, caseIndex) => {
      if (executionCase.case_id === caseId)
        matches.push({ receipt, executionCase, receiptIndex, caseIndex });
    });
  });
  matches.sort((left, right) => {
    const byTime = receiptTimestamp(left.receipt) - receiptTimestamp(right.receipt);
    return byTime !== 0 ? byTime : left.receiptIndex - right.receiptIndex;
  });
  return matches.at(-1);
}

function isLaterReceiptMatch(left: ReceiptCaseMatch, right: ReceiptCaseMatch): boolean {
  const byTime = receiptTimestamp(left.receipt) - receiptTimestamp(right.receipt);
  return byTime > 0 || (byTime === 0 && left.receiptIndex > right.receiptIndex);
}

function setLatestReceiptMatch(
  matches: Map<string, ReceiptCaseMatch>,
  key: string,
  candidate: ReceiptCaseMatch,
): void {
  const current = matches.get(key);
  if (!current || isLaterReceiptMatch(candidate, current)) matches.set(key, candidate);
}

function executionRowForReceipt(
  workbook: WorkbookData,
  caseId: string,
  receipt: ExecutionReceipt,
): WorkbookRow | undefined {
  const context = valueString(receipt.run.run_context) ?? "";
  return workbook.executionRows.find(
    (row) => row.test_case_id === caseId && executionContextMatches(row.run_context ?? "", context),
  );
}

function receiptContainsEvidence(
  root: string,
  executionCase: ExecutionCase,
  evidence: string,
): boolean {
  const canonical = canonicalEvidenceReference(root, evidence);
  if (!canonical) return false;
  return executionCase.evidence
    .map((reference) => canonicalEvidenceReference(root, reference))
    .some((reference) => reference === canonical);
}

function validateC09WorkbookPair(
  root: string,
  workbook: WorkbookData,
  initial: ReceiptCaseMatch,
  repaired: ReceiptCaseMatch,
  label: string,
  issues: Issue[],
): boolean {
  let valid = true;
  const initialRow = executionRowForReceipt(
    workbook,
    initial.executionCase.case_id ?? "",
    initial.receipt,
  );
  if (!initialRow) {
    addIssue(
      issues,
      "incomplete",
      `${label} initial Workbook row is missing: ${initial.executionCase.case_id}`,
    );
    valid = false;
  } else {
    if ((initialRow.result ?? "").trim() !== "Fail") {
      addIssue(
        issues,
        "failure",
        `${label} initial Workbook row must be Fail: ${initial.executionCase.case_id}`,
      );
      valid = false;
    }
    for (const field of ["failure_category", "cause", "action"] as const) {
      if (!(initialRow[field] ?? "").trim()) {
        addIssue(
          issues,
          "incomplete",
          `${label} initial Workbook row is missing ${field}: ${initial.executionCase.case_id}`,
        );
        valid = false;
      }
    }
    const evidence = (initialRow.evidence ?? "").trim();
    if (!evidence || !receiptContainsEvidence(root, initial.executionCase, evidence)) {
      addIssue(
        issues,
        "failure",
        `${label} initial Workbook Evidence is not linked to its Receipt: ${initial.executionCase.case_id}`,
      );
      valid = false;
    }
  }

  const repairedRow = executionRowForReceipt(
    workbook,
    repaired.executionCase.case_id ?? "",
    repaired.receipt,
  );
  if (!repairedRow) {
    addIssue(
      issues,
      "incomplete",
      `${label} repaired Workbook row is missing: ${repaired.executionCase.case_id}`,
    );
    valid = false;
  } else {
    if ((repairedRow.result ?? "").trim() !== "Pass") {
      addIssue(
        issues,
        "failure",
        `${label} repaired Workbook row must be Pass: ${repaired.executionCase.case_id}`,
      );
      valid = false;
    }
    const evidence = (repairedRow.evidence ?? "").trim();
    if (!evidence || !receiptContainsEvidence(root, repaired.executionCase, evidence)) {
      addIssue(
        issues,
        "failure",
        `${label} repaired Workbook Evidence is not linked to its Receipt: ${repaired.executionCase.case_id}`,
      );
      valid = false;
    }
  }
  return valid;
}

function matchesLearnerCiEvidence(
  content: string,
  ci: Record<string, unknown>,
  caseId: string,
): boolean {
  if (content.includes("Generated by Training Receipt producer")) return false;
  const expected = new Map<string, unknown>([
    ["run id", ci.github_run_id],
    ["run attempt", ci.github_run_attempt],
    ["check", `${ci.workflow} / ${ci.job}`],
    ["artifact", ci.artifact_name],
    ["case", caseId],
  ]);
  const confirmed = new Set<string>();
  let successful = false;
  for (const line of content.split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "result") {
      if (!/^(?:success|passed|pass)$/i.test(value)) return false;
      successful = true;
    } else if (expected.has(key)) {
      if (value !== expected.get(key)) return false;
      confirmed.add(key);
    }
  }
  return successful && confirmed.size === expected.size;
}

function validateLatestLearnerCodeDigests(
  root: string,
  workbook: WorkbookData,
  receipts: ExecutionReceipt[],
  receiptFiles: string[],
  issues: Issue[],
): void {
  const learnerCaseIds = new Set(workbook.playwrightLearnerCaseIds);
  const allMatchesByCase = new Map<string, ReceiptCaseMatch[]>();
  const matchesByCaseAndContext = new Map<string, ReceiptCaseMatch[]>();
  for (const [receiptIndex, receipt] of receipts.entries()) {
    const context = valueString(receipt.run.run_context) ?? "";
    if (isDiagnosticInitialContext(context) || isDiagnosticRepairedContext(context)) continue;
    for (const [caseIndex, executionCase] of receipt.cases.entries()) {
      const caseId = executionCase.case_id;
      if (
        !caseId ||
        !learnerCaseIds.has(caseId) ||
        !executionCase.implementation_path ||
        typeof executionCase.code_digest !== "string"
      )
        continue;
      const match = { receipt, executionCase, receiptIndex, caseIndex } satisfies ReceiptCaseMatch;
      const allMatches = allMatchesByCase.get(caseId) ?? [];
      allMatches.push(match);
      allMatchesByCase.set(caseId, allMatches);
      const contextKey = `${caseId}::${normalizedExecutionContext(context)}`;
      const contextMatches = matchesByCaseAndContext.get(contextKey) ?? [];
      contextMatches.push(match);
      matchesByCaseAndContext.set(contextKey, contextMatches);
    }
  }

  for (const [contextKey, contextMatches] of matchesByCaseAndContext) {
    contextMatches.sort((left, right) => {
      const byTime = receiptTimestamp(left.receipt) - receiptTimestamp(right.receipt);
      return byTime !== 0 ? byTime : left.receiptIndex - right.receiptIndex;
    });
    const latest = contextMatches.at(-1);
    if (!latest || !latest.executionCase.implementation_path) continue;
    const expectedDigest = learnerCodeDigest(root, latest.executionCase.implementation_path);
    if (expectedDigest === undefined) {
      addIssue(
        issues,
        "incomplete",
        `Learner code is missing or unreadable: ${latest.executionCase.implementation_path}`,
      );
      continue;
    }
    if (latest.executionCase.code_digest === expectedDigest) continue;
    const caseId = contextKey.split("::", 1)[0] ?? "";
    const laterCurrentReceipt = (allMatchesByCase.get(caseId) ?? []).some(
      (candidate) =>
        isLaterReceiptMatch(candidate, latest) &&
        candidate.executionCase.code_digest === expectedDigest,
    );
    if (laterCurrentReceipt) continue;
    const receiptFile = receiptFiles[latest.receiptIndex] ?? `receipt[${latest.receiptIndex}]`;
    addIssue(
      issues,
      "failure",
      `${receiptFile}.cases[${latest.caseIndex}].code_digest does not match learner code: ${latest.executionCase.implementation_path}`,
    );
  }
}

function validatePart2CiReferences(
  root: string,
  mode: CompletionMode,
  workbook: WorkbookData,
  receipts: ExecutionReceipt[],
  receiptFiles: string[],
  issues: Issue[],
): { complete: boolean; receiptIndex?: number; humanEvidenceRefs: string[] } {
  if (mode !== "part2") return { complete: true, humanEvidenceRefs: [] };
  const ciReceiptIndices = receipts
    .map((receipt, index) => ({ receipt, index }))
    .filter(({ receipt }) => typeof receipt.run.ci_sha === "string" || isRecord(receipt.run.ci))
    .sort((left, right) => {
      const byTime = receiptTimestamp(left.receipt) - receiptTimestamp(right.receipt);
      return byTime !== 0 ? byTime : left.index - right.index;
    });
  const latest = ciReceiptIndices.at(-1);
  if (!latest) {
    addIssue(issues, "incomplete", "Part 2 requires an Execution Receipt with CI references");
    return { complete: false, humanEvidenceRefs: [] };
  }

  const ciReceiptIndex = latest.index;
  const receipt = latest.receipt;
  const run = receipt.run;
  const ci = isRecord(run.ci) ? run.ci : undefined;
  let complete = true;
  const humanEvidenceRefs: string[] = [];
  const receiptLabel = receiptFiles[ciReceiptIndex] ?? `receipt[${ciReceiptIndex}]`;
  if (!ci) {
    addIssue(issues, "failure", `Part 2 CI metadata is missing: ${receiptLabel}`);
    return { complete: false, receiptIndex: ciReceiptIndex, humanEvidenceRefs };
  }

  const required = [
    "github_run_id",
    "github_run_attempt",
    "github_sha",
    "repository",
    "workflow",
    "job",
    "artifact_name",
  ] as const;
  for (const field of required) {
    if (typeof ci[field] !== "string" || !ci[field].trim()) {
      addIssue(issues, "incomplete", `Part 2 CI reference is missing: ${field}`);
      complete = false;
    }
  }
  if (typeof ci.github_sha !== "string" || !FULL_SHA.test(ci.github_sha)) {
    addIssue(issues, "failure", "Part 2 github_sha must be a full lowercase SHA");
    complete = false;
  }
  if (typeof run.ci_sha !== "string" || !FULL_SHA.test(run.ci_sha)) {
    addIssue(issues, "failure", "Part 2 ci_sha must be a full lowercase SHA");
    complete = false;
  } else if (typeof ci.github_sha === "string" && run.ci_sha !== ci.github_sha) {
    addIssue(issues, "failure", "Part 2 ci_sha does not match ci.github_sha");
    complete = false;
  }
  if (typeof run.submission_sha !== "string" || !FULL_SHA.test(run.submission_sha)) {
    addIssue(issues, "incomplete", "Part 2 requires the learner PR head submission_sha");
    complete = false;
  }
  if (
    typeof run.training_copy_source_sha !== "string" ||
    !FULL_SHA.test(run.training_copy_source_sha)
  ) {
    addIssue(
      issues,
      "incomplete",
      "Part 2 requires training_copy_source_sha from the prepared Training Copy",
    );
    complete = false;
  }
  if (typeof run.execution_sha !== "string" || !FULL_SHA.test(run.execution_sha)) {
    addIssue(issues, "incomplete", "Part 2 requires execution_sha from the selected CI Receipt");
    complete = false;
  }
  if (
    typeof ci.github_run_id !== "string" ||
    !/^\d+$/.test(ci.github_run_id) ||
    typeof ci.github_run_attempt !== "string" ||
    !/^\d+$/.test(ci.github_run_attempt)
  ) {
    addIssue(issues, "failure", "Part 2 GitHub Run ID and attempt must be numeric strings");
    complete = false;
  } else {
    const expectedArtifact = `training-web-${ci.github_run_id}-${ci.github_run_attempt}`;
    if (ci.artifact_name !== expectedArtifact) {
      addIssue(
        issues,
        "failure",
        `Part 2 artifact_name must match the selected Run: ${expectedArtifact}`,
      );
      complete = false;
    }
  }

  const ciCaseIds = new Set(
    receipt.cases
      .map((executionCase) => executionCase.case_id)
      .filter((caseId): caseId is string => caseId !== null),
  );
  const learnerCiCaseIds = workbook.playwrightLearnerCaseIds.filter((caseId) =>
    ciCaseIds.has(caseId),
  );
  if (learnerCiCaseIds.length !== workbook.playwrightLearnerCaseIds.length) {
    addIssue(issues, "incomplete", "Part 2 CI Receipt does not contain every learner Case");
    complete = false;
  }

  // A later local/mobile run may supersede historical runs, but cannot vouch
  // for the submitted code in the selected CI run. Each Case repeats the
  // learner source manifest, so read each submitted file at most once here.
  const currentDigests = new Map<string, string | undefined>();
  for (const [index, entry] of receipt.cases.entries()) {
    if (!entry.case_id || !learnerCiCaseIds.includes(entry.case_id)) continue;
    if (!entry.implementation_path || !entry.code_digest) {
      // validateReceipt already reports missing required Case fields.
      complete = false;
      continue;
    }
    const checkDigest = (file: string, recorded: string, field: string): void => {
      if (!currentDigests.has(file)) currentDigests.set(file, learnerCodeDigest(root, file));
      const current = currentDigests.get(file);
      if (current === recorded) return;
      if (current === undefined) {
        addIssue(issues, "incomplete", `Part 2 CI learner code is missing or unreadable: ${file}`);
      } else {
        addIssue(
          issues,
          "failure",
          `${receiptLabel}.cases[${index}].${field} does not match learner code: ${file}`,
        );
      }
      complete = false;
    };
    checkDigest(entry.implementation_path, entry.code_digest, "code_digest");
    // sync-handoff only copies learner JS/TS sources, not generated reports.
    for (const [file, digest] of Object.entries(entry.code_digests ?? {})) {
      if (/\.(?:[cm]?tsx?|[cm]?jsx?)$/i.test(file)) checkDigest(file, digest, "code_digests");
    }
  }

  for (const caseId of learnerCiCaseIds) {
    const row = workbook.executionRows.find(
      (candidate) =>
        candidate.test_case_id === caseId &&
        isCiContext((candidate.run_context ?? "").trim()) &&
        (candidate.result ?? "").trim() === "Pass",
    );
    const reference = row ? canonicalEvidenceReference(root, (row.evidence ?? "").trim()) : null;
    let validHumanEvidence = false;
    if (reference && !/^https?:\/\//i.test(reference)) {
      const candidate = relativeEvidencePath(root, reference);
      if (candidate && fs.existsSync(candidate)) {
        try {
          const content = fs.readFileSync(candidate, "utf8");
          validHumanEvidence = matchesLearnerCiEvidence(content, ci, caseId);
        } catch {
          validHumanEvidence = false;
        }
      }
    }
    if (!validHumanEvidence) {
      addIssue(
        issues,
        "incomplete",
        `Part 2 requires learner-confirmed Run/Check/Artifact Evidence for ${caseId}`,
      );
      complete = false;
    } else if (reference) {
      humanEvidenceRefs.push(reference);
    }
  }

  return {
    complete,
    receiptIndex: ciReceiptIndex,
    humanEvidenceRefs: [...new Set(humanEvidenceRefs)],
  };
}

function readReceipts(
  root: string,
  workbook: WorkbookData,
  issues: Issue[],
): { receipts: ExecutionReceipt[]; files: string[] } {
  const allReceiptFiles = listFiles(root, "receipts", issues);
  for (const file of allReceiptFiles) {
    if (!file.toLowerCase().endsWith(".json"))
      addIssue(issues, "failure", `Receipts directory contains a non-JSON file: ${file}`);
  }
  const receiptFiles = allReceiptFiles.filter((file) => file.toLowerCase().endsWith(".json"));
  const receipts: ExecutionReceipt[] = [];
  const parsedReceiptFiles: string[] = [];
  for (const relativePath of receiptFiles) {
    if (path.basename(relativePath) === "completion-receipt.json") {
      addIssue(issues, "failure", "Completion Receipt must not be placed in receipts/");
      continue;
    }
    const text = readRegularFile(root, relativePath, issues, "incomplete");
    if (text === undefined) continue;
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      addIssue(issues, "failure", `Execution Receipt is not valid JSON: ${relativePath}`);
      continue;
    }
    const receipt = validateReceipt(root, relativePath, value, workbook, issues);
    if (receipt) {
      receipts.push(receipt);
      parsedReceiptFiles.push(relativePath);
    }
  }
  validateLatestLearnerCodeDigests(root, workbook, receipts, parsedReceiptFiles, issues);
  return { receipts, files: parsedReceiptFiles };
}

function canonicalEvidenceReference(root: string, value: string): string | null {
  if (/^https?:\/\//i.test(value.trim())) return value.trim();
  const candidate = relativeEvidencePath(root, value);
  if (!candidate || !fs.existsSync(candidate)) return null;
  try {
    if (!fs.statSync(candidate).isFile() || !isSafeFileReference(root, candidate)) return null;
    return normalizedRepositoryPath(path.relative(root, candidate));
  } catch {
    return null;
  }
}

function executionResultMatches(rowResult: string, status: string): boolean {
  if (rowResult === "Pass") return status === "passed";
  if (rowResult === "Fail") return ["failed", "timedOut", "interrupted"].includes(status);
  return ["not-run", "skipped"].includes(status);
}

function validateExecutionTableBinding(
  root: string,
  workbook: WorkbookData,
  receipts: ExecutionReceipt[],
  issues: Issue[],
): boolean {
  const learnerCaseIds = new Set(workbook.playwrightLearnerCaseIds);
  const rowsByCase = new Map<string, WorkbookRow[]>();
  for (const row of workbook.executionRows) {
    const caseId = row.test_case_id ?? "";
    const context = (row.run_context ?? "").trim();
    const isDiagnosticRow =
      isDiagnosticInitialContext(context) ||
      isDiagnosticRepairedContext(context) ||
      isNaturalC09FailureContext(context) ||
      isNaturalC09RepairedContext(context);
    if (
      !learnerCaseIds.has(caseId) &&
      caseId !== PROVIDED_C10_CASE_ID &&
      !(isDiagnosticRow && workbook.testCases.has(caseId))
    )
      continue;
    const rows = rowsByCase.get(caseId) ?? [];
    rows.push(row);
    rowsByCase.set(caseId, rows);
  }
  let complete = true;
  for (const caseId of learnerCaseIds) {
    if (!rowsByCase.has(caseId)) {
      addIssue(issues, "incomplete", `Execution table has no row for learner Case: ${caseId}`);
      complete = false;
    }
  }

  for (const row of workbook.executionRows) {
    const caseId = row.test_case_id ?? "";
    const context = (row.run_context ?? "").trim();
    const isDiagnosticRow =
      isDiagnosticInitialContext(context) ||
      isDiagnosticRepairedContext(context) ||
      isNaturalC09FailureContext(context) ||
      isNaturalC09RepairedContext(context);
    if (
      !learnerCaseIds.has(caseId) &&
      caseId !== PROVIDED_C10_CASE_ID &&
      !(isDiagnosticRow && workbook.testCases.has(caseId))
    )
      continue;
    const result = (row.result ?? "").trim();
    const rowEvidence = (row.evidence ?? "").trim();
    const match = latestReceiptCaseMatch(receipts, caseId, context);
    if (result === "Not run") {
      if (match && !executionResultMatches(result, match.executionCase.status)) {
        addIssue(
          issues,
          "failure",
          `Execution table says Not run but Receipt has a result: ${caseId}/${context}`,
        );
        complete = false;
      }
      continue;
    }
    if (!match) {
      const matchingRunExists = receipts.some((receipt) =>
        executionContextMatches(context, valueString(receipt.run.run_context) ?? ""),
      );
      addIssue(
        issues,
        matchingRunExists ? "not-run" : "failure",
        matchingRunExists
          ? `Execution table Case was not present in the matching Receipt: ${caseId}/${context}`
          : `Execution table result has no matching Receipt: ${caseId}/${context}`,
      );
      complete = false;
      continue;
    }
    if (!executionResultMatches(result, match.executionCase.status)) {
      addIssue(
        issues,
        "failure",
        `Execution table result does not match Receipt: ${caseId}/${context}`,
      );
      complete = false;
    }
    const canonicalRowEvidence = canonicalEvidenceReference(root, rowEvidence);
    if (!canonicalRowEvidence) {
      addIssue(issues, "incomplete", `Execution table Evidence is missing: ${caseId}/${context}`);
      complete = false;
      continue;
    }
    // CI confirmation is deliberately learner-authored after the machine
    // Receipt is produced. It is checked against the selected CI Receipt in
    // validatePart2CiReferences, so it must not be forced into the Receipt's
    // automatically generated case evidence here.
    if (!isCiContext(context)) {
      const receiptEvidence = new Set(
        match.executionCase.evidence
          .map((reference) => canonicalEvidenceReference(root, reference))
          .filter((reference): reference is string => reference !== null),
      );
      if (!receiptEvidence.has(canonicalRowEvidence)) {
        addIssue(
          issues,
          "failure",
          `Execution table Evidence is not linked to the matching Receipt: ${caseId}/${context}`,
        );
        complete = false;
      }
    }
  }
  return complete;
}

function isC10Context(value: string): boolean {
  return normalizedExecutionContext(value) === C10_IMPROVEMENT_CONTEXT.replaceAll("-", "");
}

function isC10BeforeContext(value: string): boolean {
  return normalizedExecutionContext(value) === C10_BEFORE_CONTEXT.replaceAll("-", "");
}

type C10ImprovementRecord = {
  targetPath: string;
};

function parseC10ImprovementRecord(value: string): C10ImprovementRecord | null {
  const targetPath = value.match(/Improvement\s+Target\s*:\s*([^;\r\n]+)/i)?.[1]?.trim();
  if (!targetPath) return null;
  return { targetPath: normalizedRepositoryPath(targetPath) };
}

function receiptDigestForPath(match: ReceiptCaseMatch, targetPath: string): string | undefined {
  const normalizedTarget = normalizedRepositoryPath(targetPath);
  const recorded = match.executionCase.code_digests?.[normalizedTarget];
  if (typeof recorded === "string") return recorded;
  if (
    normalizedRepositoryPath(match.executionCase.implementation_path ?? "") === normalizedTarget &&
    typeof match.executionCase.code_digest === "string"
  )
    return match.executionCase.code_digest;
  return undefined;
}

function validateC10Improvement(
  root: string,
  workbook: WorkbookData,
  receipts: ExecutionReceipt[],
  issues: Issue[],
): boolean {
  const learnerCaseIds = new Set(workbook.playwrightLearnerCaseIds);
  const eligibleCaseIds = new Set([...learnerCaseIds, PROVIDED_C10_CASE_ID]);
  // Non-passing rows are already checked against their Receipt by Workbook binding.
  // Only successful claims can demonstrate C10; every submitted Pass must be supported.
  const rows = workbook.executionRows.filter(
    (row) =>
      eligibleCaseIds.has(row.test_case_id ?? "") &&
      isC10Context(row.run_context ?? "") &&
      (row.result ?? "").trim() === "Pass",
  );
  if (rows.length === 0) {
    addIssue(
      issues,
      "incomplete",
      `C10 requires a ${C10_IMPROVEMENT_CONTEXT} Workbook row with an improvement and rerun`,
    );
    return false;
  }

  let complete = true;
  for (const row of rows) {
    const caseId = row.test_case_id ?? "";
    const missingFields = ["cause", "action", "improvement"].filter(
      (field) => !(row[field] ?? "").trim(),
    );
    const evidence = canonicalEvidenceReference(root, (row.evidence ?? "").trim());
    const match = latestReceiptCaseMatch(receipts, caseId, row.run_context ?? "");
    let valid = missingFields.length === 0 && evidence !== null;
    if (missingFields.length > 0) {
      addIssue(
        issues,
        "incomplete",
        `C10 improvement record is missing ${missingFields.join(", ")}: ${caseId}`,
      );
    }
    if (!evidence) {
      addIssue(issues, "incomplete", `C10 improvement Evidence is missing: ${caseId}`);
      valid = false;
    }
    const improvementRecord = parseC10ImprovementRecord(row.improvement ?? "");
    let currentTargetDigest: string | undefined;
    if (!improvementRecord) {
      addIssue(
        issues,
        "incomplete",
        `C10 improvement must state Improvement Target; Before/After Digest is generated by the Receipt: ${caseId}`,
      );
      valid = false;
    } else if (
      !safeRelativePath(improvementRecord.targetPath) ||
      !improvementRecord.targetPath.startsWith("training/playwright/")
    ) {
      addIssue(issues, "failure", `C10 improvement target metadata is unsafe: ${caseId}`);
      valid = false;
    } else if (isProvidedImplementationPath(improvementRecord.targetPath)) {
      addIssue(
        issues,
        "failure",
        `C10 improvement target must be learner-owned code: ${improvementRecord.targetPath}`,
      );
      valid = false;
    } else {
      currentTargetDigest = learnerCodeDigest(root, improvementRecord.targetPath);
      if (currentTargetDigest === undefined) {
        addIssue(issues, "incomplete", `C10 improvement target file is missing: ${caseId}`);
        valid = false;
      }
    }
    if (!match) {
      addIssue(issues, "incomplete", `C10 improvement rerun Receipt is missing: ${caseId}`);
      valid = false;
    } else {
      if (match.executionCase.status !== "passed" || match.receipt.run.exit_code !== 0) {
        addIssue(issues, "failure", `C10 improvement rerun did not Pass: ${caseId}`);
        valid = false;
      }
      if (match.executionCase.retries.some((retry) => isRetryFailure(retry.status))) {
        addIssue(issues, "incomplete", `C10 improvement rerun requires a clean run: ${caseId}`);
        valid = false;
      }
      const mappedPath = workbook.mappings.get(caseId)?.implementation_path ?? "";
      const isProvidedExercise = caseId === PROVIDED_C10_CASE_ID;
      if (
        !isProvidedExercise &&
        (!mappedPath ||
          normalizedRepositoryPath(match.executionCase.implementation_path ?? "") !==
            normalizedRepositoryPath(mappedPath))
      ) {
        addIssue(
          issues,
          "failure",
          `C10 improvement rerun does not match the learner Workbook mapping: ${caseId}`,
        );
        valid = false;
      }
      const afterDigest = improvementRecord
        ? receiptDigestForPath(match, improvementRecord.targetPath)
        : undefined;
      if (!afterDigest) {
        addIssue(
          issues,
          "incomplete",
          `C10 improved Receipt has no machine digest for the target: ${caseId}`,
        );
        valid = false;
      } else if (currentTargetDigest !== undefined && currentTargetDigest !== afterDigest) {
        addIssue(
          issues,
          "failure",
          `C10 improved Receipt target digest does not match current code: ${caseId}`,
        );
        valid = false;
      }
      if (evidence) {
        const receiptEvidence = match.executionCase.evidence
          .map((reference) => canonicalEvidenceReference(root, reference))
          .filter((reference): reference is string => reference !== null);
        if (!receiptEvidence.includes(evidence)) {
          addIssue(
            issues,
            "failure",
            `C10 improvement Evidence is not linked to its Receipt: ${caseId}`,
          );
          valid = false;
        }
      }

      const afterTimestamp = receiptTimestamp(match.receipt);
      const beforeCandidates: ReceiptCaseMatch[] = [];
      const beforeWorkbookRows = workbook.executionRows.filter(
        (row) =>
          row.test_case_id === caseId &&
          isC10BeforeContext(row.run_context ?? "") &&
          (row.result ?? "").trim() === "Pass" &&
          (row.evidence ?? "").trim() !== "",
      );
      if (beforeWorkbookRows.length === 0) {
        addIssue(issues, "incomplete", `C10 improvement before Workbook row is missing: ${caseId}`);
        valid = false;
      }
      for (const [receiptIndex, receipt] of receipts.entries()) {
        const context = valueString(receipt.run.run_context) ?? "";
        if (
          isC10Context(context) ||
          !isC10BeforeContext(context) ||
          isDiagnosticInitialContext(context) ||
          isDiagnosticRepairedContext(context) ||
          isNaturalC09FailureContext(context) ||
          isNaturalC09RepairedContext(context) ||
          isExpectedFailureContext(context) ||
          isBlockedRun(receipt.run)
        )
          continue;
        if (receipt.run.exit_code !== 0) continue;
        for (const [caseIndex, executionCase] of receipt.cases.entries()) {
          if (
            executionCase.case_id !== caseId ||
            executionCase.status !== "passed" ||
            executionCase.evidence.length === 0 ||
            executionCase.retries.some((retry) => isRetryFailure(retry.status)) ||
            receiptTimestamp(receipt) >= afterTimestamp
          )
            continue;
          if (
            !isProvidedExercise &&
            normalizedRepositoryPath(executionCase.implementation_path ?? "") !==
              normalizedRepositoryPath(mappedPath)
          )
            continue;
          if (
            !improvementRecord ||
            !receiptDigestForPath(
              { receipt, executionCase, receiptIndex, caseIndex },
              improvementRecord.targetPath,
            )
          )
            continue;
          beforeCandidates.push({ receipt, executionCase, receiptIndex, caseIndex });
        }
      }
      beforeCandidates.sort((left, right) => {
        const byTime = receiptTimestamp(left.receipt) - receiptTimestamp(right.receipt);
        return byTime !== 0 ? byTime : left.receiptIndex - right.receiptIndex;
      });
      const before = beforeCandidates.at(-1);
      if (!before) {
        addIssue(issues, "incomplete", `C10 improvement before Receipt is missing: ${caseId}`);
        valid = false;
      } else {
        const beforeEvidence = new Set(
          before.executionCase.evidence
            .map((reference) => canonicalEvidenceReference(root, reference))
            .filter((reference): reference is string => reference !== null),
        );
        const improvedEvidence = new Set(
          match.executionCase.evidence
            .map((reference) => canonicalEvidenceReference(root, reference))
            .filter((reference): reference is string => reference !== null),
        );
        if ([...beforeEvidence].some((reference) => improvedEvidence.has(reference))) {
          addIssue(
            issues,
            "failure",
            `C10 improvement before and improved share Evidence: ${caseId}`,
          );
          valid = false;
        }
        const beforeDigest = improvementRecord
          ? receiptDigestForPath(before, improvementRecord.targetPath)
          : undefined;
        const afterDigest = improvementRecord
          ? receiptDigestForPath(match, improvementRecord.targetPath)
          : undefined;
        if (!beforeDigest || !afterDigest || beforeDigest === afterDigest) {
          addIssue(
            issues,
            "incomplete",
            `C10 improvement did not prove a changed machine-tracked target: ${caseId}`,
          );
          valid = false;
        }
      }
    }
    if (!valid) complete = false;
  }
  return complete;
}

function hasC11Record(content: string): boolean {
  return [
    /^\s*Branch\s*:\s*\S+/im,
    /^\s*Commit\s*:\s*\S+/im,
    /^\s*Diff\s*:\s*\S+/im,
    /^\s*(?:Pull\s+Request|PR)\s*:\s*\S+/im,
    /^\s*Review\s*:\s*\S+/im,
    /^\s*Reason\s*:\s*\S+/im,
  ].every((pattern) => pattern.test(content));
}

function validateC11ChangeManagement(root: string, mode: CompletionMode, issues: Issue[]): boolean {
  if (mode !== "part2") return true;
  const candidatePaths = new Set<string>(listFiles(root, "evidence", issues));
  const selfCheckPath = path.join("self-check", "P2-03.md");
  if (fs.existsSync(path.join(root, selfCheckPath))) candidatePaths.add(selfCheckPath);
  for (const relativePath of candidatePaths) {
    const content = readRegularFile(root, relativePath, issues, "incomplete");
    if (content !== undefined && hasC11Record(content)) return true;
  }
  addIssue(
    issues,
    "incomplete",
    "C11 requires a learner record containing Branch, Commit, Diff, Pull Request, Review, and Reason",
  );
  return false;
}

function classifyExecution(
  root: string,
  mode: CompletionMode,
  workbook: WorkbookData,
  receipts: ExecutionReceipt[],
  issues: Issue[],
): { executedCaseIds: string[]; evidenceComplete: boolean; c09Complete: boolean } {
  const learnerCaseIds = new Set(workbook.playwrightLearnerCaseIds);
  const matched = new Set<string>();
  const latestExecutions = new Map<string, ReceiptCaseMatch>();
  const diagnosticInitial = new Map<string, ReceiptCaseMatch>();
  const diagnosticRepaired = new Map<string, ReceiptCaseMatch>();
  const naturalFailure = new Map<string, ReceiptCaseMatch>();
  const naturalRepaired = new Map<string, ReceiptCaseMatch>();
  let evidenceComplete = true;
  const replaceIfNewer = (key: string, match: ReceiptCaseMatch): void =>
    setLatestReceiptMatch(latestExecutions, key, match);
  const latestRuns = new Map<string, { receipt: ExecutionReceipt; receiptIndex: number }>();
  for (const [receiptIndex, receipt] of receipts.entries()) {
    const context = normalizedExecutionContext(valueString(receipt.run.run_context) ?? "");
    const current = latestRuns.get(context);
    if (
      !current ||
      receiptTimestamp(receipt) > receiptTimestamp(current.receipt) ||
      (receiptTimestamp(receipt) === receiptTimestamp(current.receipt) &&
        receiptIndex > current.receiptIndex)
    )
      latestRuns.set(context, { receipt, receiptIndex });
  }
  for (const { receipt } of latestRuns.values()) {
    if (isBlockedRun(receipt.run))
      addIssue(
        issues,
        "blocked",
        `Execution environment is blocked: ${valueString(receipt.run.run_context) ?? "unknown"} (${valueString(receipt.run.blocked_reason) ?? "reason unavailable"})`,
      );
  }
  for (const [receiptIndex, receipt] of receipts.entries()) {
    const runContext = typeof receipt.run.run_context === "string" ? receipt.run.run_context : "";
    for (const [caseIndex, executionCase] of receipt.cases.entries()) {
      const caseId = executionCase.case_id;
      const isExpectedFailure = isExpectedFailureContext(runContext);
      const isDiagnosticInitial = isDiagnosticInitialContext(runContext);
      const isDiagnosticRepaired = isDiagnosticRepairedContext(runContext);
      const isNaturalFailure = isNaturalC09FailureContext(runContext);
      const isNaturalRepair = isNaturalC09RepairedContext(runContext);
      const isDiagnostic =
        isDiagnosticInitial || isDiagnosticRepaired || isNaturalFailure || isNaturalRepair;
      if (isExpectedFailure) continue;
      if (caseId === null) {
        if (!isProvidedAssetCase(executionCase))
          addIssue(issues, "incomplete", `Execution Case ID could not be resolved: ${runContext}`);
        continue;
      }
      const knownWorkbookCase = workbook.testCases.has(caseId);
      const isLearnerCase = learnerCaseIds.has(caseId);
      const isProvidedCase =
        isProvidedCaseId(caseId) || (isProvidedAssetCase(executionCase) && !isDiagnostic);
      if (!knownWorkbookCase && !isLearnerCase && !isProvidedCase) {
        addIssue(issues, "failure", `Receipt refers to an unknown Workbook Case: ${caseId}`);
        continue;
      }
      if (isProvidedCase) continue;
      if (!isLearnerCase && !isDiagnostic) {
        if (!isProvidedAssetCase(executionCase))
          addIssue(issues, "failure", `Receipt refers to a non-learner Case: ${caseId}`);
        continue;
      }
      if (isLearnerCase && !isDiagnostic) matched.add(caseId);
      const match = { receipt, executionCase, receiptIndex, caseIndex };
      if (isLearnerCase || isDiagnostic)
        replaceIfNewer(`${caseId}\u0000${normalizedExecutionContext(runContext)}`, match);
      if (isDiagnosticInitial) setLatestReceiptMatch(diagnosticInitial, caseId, match);
      if (isDiagnosticRepaired) setLatestReceiptMatch(diagnosticRepaired, caseId, match);
      if (isNaturalFailure) setLatestReceiptMatch(naturalFailure, caseId, match);
      if (isNaturalRepair) setLatestReceiptMatch(naturalRepaired, caseId, match);
    }
  }

  // A learner run can fail overall while other Cases pass. Keep run, retry and
  // Evidence checks for those Cases, but only diagnose actual learner failures.
  const isPassingCompanion = ({ receipt, executionCase }: ReceiptCaseMatch): boolean =>
    executionCase.status === "passed" &&
    executionCase.case_id !== null &&
    learnerCaseIds.has(executionCase.case_id) &&
    isNaturalC09FailureContext(valueString(receipt.run.run_context) ?? "") &&
    receipt.cases.some(
      (other) =>
        other.status === "failed" &&
        other.case_id !== null &&
        other.case_id !== executionCase.case_id &&
        learnerCaseIds.has(other.case_id),
    );

  for (const match of latestExecutions.values()) {
    const { receipt, executionCase } = match;
    const runContext = valueString(receipt.run.run_context) ?? "";
    const isDiagnosticInitial = isDiagnosticInitialContext(runContext);
    const isDiagnosticRepaired = isDiagnosticRepairedContext(runContext);
    const isNaturalFailure = isNaturalC09FailureContext(runContext);
    const isNaturalRepair = isNaturalC09RepairedContext(runContext);
    const isC09Initial = isDiagnosticInitial || isNaturalFailure;
    const isC09Repair = isDiagnosticRepaired || isNaturalRepair;
    const exitCode = receipt.run.exit_code;
    if (isBlockedRun(receipt.run)) continue;
    if (exitCode === null) addIssue(issues, "not-run", `Execution was not run: ${runContext}`);
    if (executionCase.evidence.length === 0) {
      addIssue(
        issues,
        "incomplete",
        `Execution Evidence is missing: ${executionCase.case_id}/${runContext}`,
      );
      evidenceComplete = false;
    }
    if (executionCase.status === "not-run" || executionCase.status === "skipped")
      addIssue(
        issues,
        "not-run",
        `Learner Case was not executed: ${executionCase.case_id}/${runContext}`,
      );
    if (
      executionCase.status === "passed" &&
      executionCase.retries.some((retry) => isRetryFailure(retry.status))
    ) {
      addIssue(
        issues,
        "incomplete",
        `Retry Failure requires a separate clean run: ${executionCase.case_id}/${runContext}`,
      );
    }
    if (isC09Initial && executionCase.status !== "failed" && !isPassingCompanion(match))
      addIssue(
        issues,
        "incomplete",
        `C09 initial run did not produce an ordinary expected Failure: ${executionCase.case_id}`,
      );
    if (isC09Initial && (typeof exitCode !== "number" || exitCode === 0))
      addIssue(
        issues,
        "incomplete",
        `C09 initial run must have a non-zero process result: ${executionCase.case_id}`,
      );
    if (isC09Repair && (executionCase.status !== "passed" || exitCode !== 0))
      addIssue(issues, "failure", `C09 repaired run did not Pass: ${executionCase.case_id}`);
    if (isRetryFailure(executionCase.status) && !isC09Initial && !isC09Repair)
      addIssue(issues, "failure", `Learner Case failed: ${executionCase.case_id}/${runContext}`);
    if (typeof exitCode === "number" && exitCode !== 0 && !isC09Initial)
      addIssue(issues, "failure", `Required execution exited with ${exitCode}: ${runContext}`);
  }

  for (const caseId of learnerCaseIds) {
    const implementationPath = workbook.mappings.get(caseId)?.implementation_path?.trim() ?? "";
    if (!matched.has(caseId) && implementationPath)
      addIssue(issues, "not-run", `No Execution Receipt for learner Case: ${caseId}`);
  }
  const validatePairs = (
    initial: Map<string, ReceiptCaseMatch>,
    repaired: Map<string, ReceiptCaseMatch>,
    label: string,
    requireCodeChange: boolean,
  ): boolean => {
    let validPair = false;
    for (const [caseId, initialMatch] of initial) {
      if (isPassingCompanion(initialMatch)) continue;
      const repairedMatch = repaired.get(caseId);
      if (!repairedMatch) {
        addIssue(issues, "not-run", `${label} repaired run is missing: ${caseId}`);
        continue;
      }
      let pairValid = true;
      if (initialMatch.receiptIndex === repairedMatch.receiptIndex) {
        addIssue(
          issues,
          "failure",
          `${label} initial and repaired must be separate Receipts: ${caseId}`,
        );
        pairValid = false;
      }
      if (receiptTimestamp(repairedMatch.receipt) <= receiptTimestamp(initialMatch.receipt)) {
        addIssue(
          issues,
          "failure",
          `${label} repaired Receipt must be later than initial Receipt: ${caseId}`,
        );
        pairValid = false;
      }
      if (
        !initialMatch.executionCase.implementation_path ||
        normalizedRepositoryPath(initialMatch.executionCase.implementation_path) !==
          normalizedRepositoryPath(repairedMatch.executionCase.implementation_path ?? "")
      ) {
        addIssue(issues, "failure", `${label} initial and repaired target differs: ${caseId}`);
        pairValid = false;
      }
      const initialEvidence = new Set(
        initialMatch.executionCase.evidence
          .map((reference) => canonicalEvidenceReference(root, reference))
          .filter((reference): reference is string => reference !== null),
      );
      const repairedEvidence = new Set(
        repairedMatch.executionCase.evidence
          .map((reference) => canonicalEvidenceReference(root, reference))
          .filter((reference): reference is string => reference !== null),
      );
      if ([...initialEvidence].some((reference) => repairedEvidence.has(reference))) {
        addIssue(issues, "failure", `${label} initial and repaired share Evidence: ${caseId}`);
        pairValid = false;
      }
      if (requireCodeChange) {
        if (
          typeof initialMatch.executionCase.code_digest !== "string" ||
          typeof repairedMatch.executionCase.code_digest !== "string" ||
          initialMatch.executionCase.code_digest === repairedMatch.executionCase.code_digest
        ) {
          addIssue(
            issues,
            "failure",
            `${label} initial and repaired must have different code_digest values: ${caseId}`,
          );
          pairValid = false;
        }
      }
      if (!validateC09WorkbookPair(root, workbook, initialMatch, repairedMatch, label, issues))
        pairValid = false;
      if (
        pairValid &&
        initialMatch.executionCase.status === "failed" &&
        initialMatch.receipt.run.exit_code !== 0 &&
        repairedMatch.executionCase.status === "passed" &&
        repairedMatch.receipt.run.exit_code === 0 &&
        initialMatch.executionCase.evidence.length > 0 &&
        repairedMatch.executionCase.evidence.length > 0
      )
        validPair = true;
    }
    for (const caseId of repaired.keys()) {
      if (!initial.has(caseId))
        addIssue(issues, "not-run", `${label} initial run is missing: ${caseId}`);
    }
    return validPair;
  };
  const diagnosticPair = validatePairs(diagnosticInitial, diagnosticRepaired, "Diagnostic", true);
  const naturalPair = validatePairs(naturalFailure, naturalRepaired, "Learner C09", false);
  let passingCompanionsComplete = true;
  for (const [caseId, initialMatch] of naturalFailure) {
    if (!isPassingCompanion(initialMatch)) continue;
    const row = executionRowForReceipt(workbook, caseId, initialMatch.receipt);
    if (!row) {
      addIssue(issues, "incomplete", `Learner C09 initial Pass Workbook row is missing: ${caseId}`);
      passingCompanionsComplete = false;
    } else if (
      (row.result ?? "").trim() !== "Pass" ||
      !receiptContainsEvidence(root, initialMatch.executionCase, (row.evidence ?? "").trim())
    ) {
      addIssue(
        issues,
        "failure",
        `Learner C09 initial Pass Workbook row must match its Receipt result and Evidence: ${caseId}`,
      );
      passingCompanionsComplete = false;
    }
  }
  const c09Complete = diagnosticPair || (naturalPair && passingCompanionsComplete);
  if (!diagnosticPair && !naturalPair)
    addIssue(
      issues,
      "not-run",
      "C09 requires diagnostic initial Failure and repaired Pass, or a documented learner Failure and repair",
    );
  if (mode === "part2" && receipts.length === 0)
    addIssue(issues, "not-run", "Part 2 CI execution has not been recorded");
  return { executedCaseIds: [...matched], evidenceComplete, c09Complete };
}

function statusFor(issues: Issue[]): CompletionStatus {
  if (issues.some((issue) => issue.kind === "failure")) return "FAIL";
  if (issues.some((issue) => issue.kind === "blocked")) return "BLOCKED";
  if (issues.some((issue) => issue.kind === "not-run")) return "NOT_RUN";
  if (issues.some((issue) => issue.kind === "incomplete")) return "INCOMPLETE";
  return "PASS";
}

function ensureRoot(rootOption: string): string {
  const root = path.resolve(rootOption);
  if (!fs.existsSync(root)) throw new Error(`handoff-root does not exist: ${root}`);
  if (!fs.statSync(root).isDirectory()) throw new Error(`handoff-root is not a directory: ${root}`);
  const realRoot = fs.realpathSync(root);
  return realRoot;
}

function writeCompletionReceipt(root: string, receipt: CompletionReceipt): string {
  const receiptPath = path.resolve(root, "completion-receipt.json");
  if (!isWithin(root, receiptPath)) throw new Error("Completion Receipt path escaped handoff-root");
  if (fs.existsSync(receiptPath)) {
    if (!fs.lstatSync(receiptPath).isFile() || !isSafeFileReference(root, receiptPath))
      throw new Error("Existing Completion Receipt is not a regular file inside handoff-root");
  }
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`, "utf8");
  return receiptPath;
}

export function checkCompletion(rootOption: string, mode: CompletionMode): CompletionCheckResult {
  if (mode !== "common" && mode !== "part2")
    throw new Error(`Unsupported completion mode: ${mode}`);
  const root = ensureRoot(rootOption);
  const issues: Issue[] = [];
  let structureComplete = true;
  for (const directory of HANDOFF_DIRECTORIES) {
    const candidate = path.join(root, directory);
    if (!fs.existsSync(candidate)) {
      addIssue(issues, "incomplete", `Handoff directory is missing: ${directory}`);
      structureComplete = false;
      continue;
    }
    if (!fs.statSync(candidate).isDirectory()) {
      addIssue(issues, "failure", `Handoff path is not a directory: ${directory}`);
      structureComplete = false;
    } else if (!isSafeFileReference(root, candidate)) {
      addIssue(issues, "failure", `Handoff directory symlink escaped root: ${directory}`);
      structureComplete = false;
    }
  }
  const workbook = validateWorkbook(root, issues);
  validateProvidedCodeBoundary(root, issues);
  const learnerCodeIds = checkLearnerCode(root, workbook, issues);
  const selfCheckComplete = validateSelfChecks(root, mode, issues);
  // Evidence is part of the fixed handoff boundary in both modes. Traverse it
  // even when C11 is not being evaluated so a symlink cycle cannot be hidden
  // behind an otherwise valid Completion check.
  listFiles(root, "evidence", issues);
  const { receipts, files: receiptFiles } = readReceipts(root, workbook, issues);
  const executionTableComplete = validateExecutionTableBinding(root, workbook, receipts, issues);
  const { executedCaseIds, evidenceComplete, c09Complete } = classifyExecution(
    root,
    mode,
    workbook,
    receipts,
    issues,
  );
  const c07WebProjectsComplete = validateLearnerWebProjects(root, workbook, receipts, issues);
  const c10Complete = validateC10Improvement(root, workbook, receipts, issues);
  const c11Complete = validateC11ChangeManagement(root, mode, issues);
  const ciValidation = validatePart2CiReferences(
    root,
    mode,
    workbook,
    receipts,
    receiptFiles,
    issues,
  );
  const ciComplete = ciValidation.complete;
  const status = statusFor(issues);
  const checkedAt = new Date().toISOString();
  const requiredCompetencies =
    mode === "common" ? [...COMMON_COMPETENCIES] : [...PART2_COMPETENCIES];
  const executionReceiptRefs = receiptFiles.filter(
    (file) => path.basename(file) !== "completion-receipt.json",
  );
  const evidenceRefs = [
    ...new Set([
      ...receipts.flatMap((executionReceipt) =>
        executionReceipt.cases.flatMap((executionCase) => executionCase.evidence),
      ),
      ...ciValidation.humanEvidenceRefs,
    ]),
  ];
  const shaFromReceipts = (field: string): string | undefined =>
    receipts
      .map((executionReceipt) => executionReceipt.run[field])
      .find((value): value is string => typeof value === "string" && FULL_SHA.test(value));
  const shaFromRun = (
    run: Record<string, unknown> | undefined,
    field: string,
  ): string | undefined => {
    const value = run?.[field];
    return typeof value === "string" && FULL_SHA.test(value) ? value : undefined;
  };
  const ciReceipt =
    ciValidation.receiptIndex === undefined ? undefined : receipts[ciValidation.receiptIndex];
  const part1DistributionSha =
    mode === "common" ? shaFromReceipts("part1_distribution_sha") : undefined;
  const trainingCopySourceSha =
    mode === "part2" ? shaFromRun(ciReceipt?.run, "training_copy_source_sha") : undefined;
  const submissionSha =
    mode === "part2"
      ? shaFromRun(ciReceipt?.run, "submission_sha")
      : shaFromReceipts("submission_sha");
  const ciSha = mode === "part2" ? shaFromRun(ciReceipt?.run, "ci_sha") : shaFromReceipts("ci_sha");
  const executionSha =
    mode === "part2"
      ? shaFromRun(ciReceipt?.run, "execution_sha")
      : shaFromReceipts("execution_sha");
  const missingRequirements = issues
    .filter((issue) => issue.kind !== "failure")
    .map((issue) => issue.message);
  const blockedReason = issues
    .filter((issue) => issue.kind === "blocked")
    .map((issue) => issue.message)
    .join("; ");
  const checkedOutputs = {
    handoff_structure: structureComplete,
    workbook_schema: !issues.some(
      (issue) =>
        issue.kind === "failure" &&
        /CSV|Workbook|ID|implementation_path|execution table|schema/i.test(issue.message),
    ),
    execution_table_binding: executionTableComplete,
    learner_code:
      learnerCodeIds.size === workbook.playwrightLearnerCaseIds.length &&
      isVerticalLearnerCase(workbook),
    c07_web_projects: c07WebProjectsComplete,
    execution_receipts:
      workbook.playwrightLearnerCaseIds.length > 0 &&
      workbook.playwrightLearnerCaseIds.every((caseId) => executedCaseIds.includes(caseId)),
    evidence: evidenceComplete,
    self_check: selfCheckComplete,
    part2_ci_references: ciComplete,
    c09_diagnostic: c09Complete,
    c10_improvement: c10Complete,
    c11_change_management: c11Complete,
  };
  const checkedCompetencies = [
    ...(checkedOutputs.learner_code &&
    checkedOutputs.c07_web_projects &&
    checkedOutputs.execution_table_binding &&
    checkedOutputs.execution_receipts &&
    checkedOutputs.evidence
      ? ["C07"]
      : []),
    ...(checkedOutputs.c09_diagnostic ? ["C09"] : []),
    ...(checkedOutputs.c10_improvement ? ["C10"] : []),
    ...(mode === "part2" && checkedOutputs.c11_change_management ? ["C11"] : []),
    ...(mode === "part2" && checkedOutputs.part2_ci_references ? ["C12"] : []),
  ];
  const receipt: CompletionReceipt = {
    schema_version: 1,
    kind: "completion-receipt",
    generated_at: checkedAt,
    mode,
    status,
    exit_code: status === "PASS" ? 0 : 1,
    reasons: [...new Set(issues.map((issue) => `${issue.kind}: ${issue.message}`))],
    checked_case_ids: workbook.learnerCaseIds,
    checked_outputs: checkedOutputs,
    execution_receipt_refs: executionReceiptRefs,
    evidence_refs: evidenceRefs,
    missing_requirements: missingRequirements,
    ...(blockedReason ? { blocked_reason: blockedReason } : {}),
    ...(part1DistributionSha ? { part1_distribution_sha: part1DistributionSha } : {}),
    ...(trainingCopySourceSha ? { training_copy_source_sha: trainingCopySourceSha } : {}),
    ...(submissionSha ? { submission_sha: submissionSha } : {}),
    ...(ciSha ? { ci_sha: ciSha } : {}),
    ...(executionSha ? { execution_sha: executionSha } : {}),
    required_competencies: requiredCompetencies,
    checked_competencies: checkedCompetencies,
    semantic_understanding: "NOT_EVALUATED",
    checked_at: checkedAt,
  };
  const receiptPath = writeCompletionReceipt(root, receipt);
  return { root, status, receiptPath, receipt };
}

function isMainModule(): boolean {
  return (
    process.argv[1] !== undefined &&
    pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
  );
}

function option(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

if (isMainModule()) {
  const mode = option("--mode");
  const root = option("--root");
  if (mode !== "common" && mode !== "part2") throw new Error("--mode must be common or part2");
  if (!root) throw new Error("--root is required");
  const result = checkCompletion(root, mode);
  console.log(
    JSON.stringify(
      { status: result.status, receipt: path.relative(process.cwd(), result.receiptPath) },
      null,
      2,
    ),
  );
  if (result.status !== "PASS") process.exitCode = 1;
}
