// @vitest-environment node
import { vi } from "vitest";
import {
  buildExecutionReceipt,
  collectLearnerCodeDigests,
  knownEnvironmentFailure,
  parseJsonReport,
  runPlaywrightWithReceipt,
} from "../../scripts/training/run-playwright-with-receipt";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const playwrightProcess = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", async (load) => ({
  ...(await load<typeof import("node:child_process")>()),
  spawnSync: playwrightProcess,
}));

describe("Execution Receipt contract", () => {
  it.each([
    "clean",
    "dirty before",
    "unrelated evidence during",
    "changed HEAD",
    "external tests",
    "nested directory",
  ])("records only the unchanged, clean execution checkout: %s", (state) => {
    const previous = process.cwd();
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "training-receipt-"));
    const repo = path.join(temp, "repo");
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
    try {
      fs.mkdirSync(repo);
      git("init", "--quiet");
      git("config", "user.name", "Receipt fixture");
      git("config", "user.email", "receipt@example.test");
      const source = path.join(repo, "learner.ts");
      fs.writeFileSync(source, "original");
      git("add", "learner.ts");
      git("commit", "--quiet", "-m", "fixture");
      const head = git("rev-parse", "HEAD");
      const cwd = state === "nested directory" ? path.join(repo, "nested") : repo;
      fs.mkdirSync(cwd, { recursive: true });
      process.chdir(cwd);
      vi.stubEnv("PLAYWRIGHT_TEST_ROOT", temp);
      if (state === "dirty before") fs.writeFileSync(source, "edited");
      playwrightProcess.mockImplementationOnce(() => {
        if (state === "dirty before") fs.writeFileSync(source, "original");
        if (state === "unrelated evidence during") fs.writeFileSync("evidence/other.txt", "other");
        if (state === "changed HEAD") git("commit", "--quiet", "--allow-empty", "-m", "next");
        return { status: 0 };
      });

      const { receiptPath, exitCode } = runPlaywrightWithReceipt({
        suite: "exercise",
        project: "training-chromium",
        rootOption: ".",
        runContext: "ci-exercise",
        ...(state === "external tests" ? { testRootOption: temp } : {}),
      });
      expect(playwrightProcess).toHaveBeenCalledTimes(1);
      expect(playwrightProcess.mock.calls[0]?.[2].env.PLAYWRIGHT_TEST_ROOT).toBe(
        state === "external tests" ? fs.realpathSync(temp) : "",
      );
      expect(exitCode).toBe(0);
      const receipt = JSON.parse(fs.readFileSync(receiptPath, "utf8"));
      expect(receipt.run.execution_sha).toBe(state === "clean" ? head : undefined);
    } finally {
      vi.unstubAllEnvs();
      process.chdir(previous);
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  it("keeps run exit_code separate from case and Retry status", () => {
    const receipt = buildExecutionReceipt({
      command: "pnpm run training:web:exercise:with-receipt",
      exitCode: 1,
      startedAt: "2026-09-17T00:00:00.000Z",
      finishedAt: "2026-09-17T00:00:01.000Z",
      environment: {
        platform: "win32",
        runtime: "Playwright Training",
        browser: "training-chromium",
        execution: "local",
      },
      runContext: "diagnostic-initial",
      project: "training-chromium",
      cases: [
        {
          case_id: "TC-CART-101",
          title: "TC-CART-101 diagnostic case",
          track: "web",
          status: "failed",
          result: "failed",
          code_digest: "e".repeat(64),
          implementation_path: "training/playwright/exercises/cart-101.spec.ts",
          evidence: ["evidence/diagnostic-initial.md"],
          retries: [
            {
              retry_index: 0,
              status: "failed",
              duration_ms: 42,
              error: "expected mismatch",
              evidence: ["evidence/diagnostic-initial.md"],
            },
          ],
        },
      ],
      trainingCopySourceSha: "a".repeat(40),
      submissionSha: "b".repeat(40),
      executionSha: "c".repeat(40),
      ciSha: "d".repeat(40),
    });

    const executionCase = receipt.cases[0];
    expect(receipt.run.exit_code).toBe(1);
    expect(executionCase).toBeDefined();
    expect(executionCase?.status).toBe("failed");
    expect(executionCase?.retries[0]?.status).toBe("failed");
    expect("exit_code" in (executionCase ?? {})).toBe(false);
    expect("exit_code" in (executionCase?.retries[0] ?? {})).toBe(false);
    expect(receipt.run.training_copy_source_sha).not.toBe(receipt.run.execution_sha);
    expect(receipt.run.submission_sha).not.toBe(receipt.run.ci_sha);
  });

  it("rejects a project outside the existing Training Playwright projects", () => {
    expect(() =>
      runPlaywrightWithReceipt({
        suite: "exercise",
        project: "chromium",
        rootOption: ".",
        runContext: "invalid",
      }),
    ).toThrow(/Unsupported Training Playwright project/);
  });

  it("resolves a Case ID from an existing Playwright annotation", () => {
    const specs = parseJsonReport(
      JSON.stringify({
        suites: [
          {
            file: "training/playwright/exercises/cart-101.spec.ts",
            specs: [
              {
                title: "learner cart case",
                tests: [
                  {
                    annotations: [{ type: "case_id", description: "TC-CART-101" }],
                    results: [{ status: "passed", duration: 12, attachments: [] }],
                  },
                ],
              },
            ],
          },
        ],
      }),
    );

    expect(specs[0]?.caseId).toBe("TC-CART-101");
  });

  it("collects learner-owned spec and helper digests but excludes provided code", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "training-receipt-digests-"));
    const write = (relativePath: string, value: string): void => {
      const target = path.join(root, relativePath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, value, "utf8");
    };
    try {
      write("training/playwright/exercises/cart-101.spec.ts", "learner spec\n");
      write("training/playwright/support/cart-helper.ts", "learner helper\n");
      write("training/playwright/support/reset-scenario.ts", "provided harness\n");
      write(
        "training/playwright/maintenance-exercises/c10-locator-maintenance.spec.ts",
        "provided exercise\n",
      );

      const digests = collectLearnerCodeDigests(root);

      expect(Object.keys(digests)).toEqual([
        "training/playwright/exercises/cart-101.spec.ts",
        "training/playwright/support/cart-helper.ts",
      ]);
      expect(digests["training/playwright/exercises/cart-101.spec.ts"]).toMatch(/^[0-9a-f]{64}$/);
      expect(digests["training/playwright/support/cart-helper.ts"]).toMatch(/^[0-9a-f]{64}$/);
      expect(digests).not.toHaveProperty("training/playwright/support/reset-scenario.ts");
      expect(digests).not.toHaveProperty(
        "training/playwright/maintenance-exercises/c10-locator-maintenance.spec.ts",
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it.each([
    ["browser executable missing", "Executable doesn't exist at /browsers/chromium", true],
    ["base URL refused", "page.goto: ERR_CONNECTION_REFUSED", true],
    ["webServer startup failure", "Error starting web server: EADDRINUSE", true],
    ["learner import failure", "Error: Cannot find module './missing-helper'", false],
    ["learner syntax failure", "SyntaxError: Unexpected token in learner spec", false],
  ])("classifies only stable environment failures as BLOCKED: %s", (_label, output, blocked) => {
    expect(Boolean(knownEnvironmentFailure(output))).toBe(blocked);
  });

  it("does not build a blocked Receipt without a reason", () => {
    expect(() =>
      buildExecutionReceipt({
        command: "pnpm run training:web:exercise:with-receipt",
        exitCode: 1,
        startedAt: "2026-09-17T00:00:00.000Z",
        finishedAt: "2026-09-17T00:00:01.000Z",
        environment: { platform: "win32" },
        runContext: "local-exercise",
        project: "training-chromium",
        cases: [],
        environmentStatus: "blocked",
      }),
    ).toThrow(/blockedReason/);
  });
});
