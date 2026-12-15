import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, lstatSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import type { JSONReport } from "@playwright/test/reporter";

function hasContent(file: string): boolean {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  return Boolean(stat?.isFile() && stat.size > 0);
}

export function verifyExpectedFailure(runRoot: string, exitCode: number | null): void {
  if (exitCode === 0) throw new Error("The expected-failure exercise unexpectedly passed.");
  if (exitCode !== 1) throw new Error(`Unexpected Playwright exit: ${exitCode}.`);

  const report: JSONReport = JSON.parse(readFileSync(join(runRoot, "report.json"), "utf8"));
  const suite = report.suites[0];
  const spec = suite?.specs[0];
  const test = spec?.tests[0];
  const result = test?.results[0];
  // A setup/navigation failure can also produce a complete set of attachments.
  if (
    report.errors.length !== 0 ||
    report.suites.length !== 1 ||
    suite?.suites?.length ||
    suite?.specs.length !== 1 ||
    spec?.file !== "failure-exercises/expected-failure.spec.ts" ||
    spec.tests.length !== 1 ||
    test?.projectName !== "training-chromium" ||
    test.expectedStatus !== "passed" ||
    test.status !== "unexpected" ||
    test.results.length !== 1 ||
    result?.retry !== 0 ||
    result.status !== "failed" ||
    result.errors.length !== 1 ||
    !result.error?.message?.split("\n")[0]?.includes("[training:expected-failure]")
  ) {
    throw new Error("Playwright did not fail solely at the intended exercise assertion.");
  }

  const results = resolve(runRoot, "test-results") + sep;
  const required = { trace: ".zip", screenshot: ".png", video: ".webm" };
  for (const [name, extension] of Object.entries(required)) {
    const found = result.attachments.some(
      (file) =>
        file.name === name &&
        file.path?.endsWith(extension) &&
        resolve(file.path).startsWith(results) &&
        hasContent(file.path),
    );
    if (!found) throw new Error(`Expected-failure evidence is missing: ${name}.`);
  }
  if (!hasContent(join(runRoot, "report", "index.html"))) {
    throw new Error("Expected-failure evidence is missing: HTML report.");
  }
}

function run(): void {
  const root = "output/training/playwright";
  mkdirSync(root, { recursive: true });
  const runRoot = mkdtempSync(join(root, "expected-failure-"));
  const packageManager = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
  console.log(`Expected-failure evidence: ${runRoot}`);
  const result = spawnSync(
    packageManager,
    [
      "exec",
      "playwright",
      "test",
      "training/playwright/failure-exercises",
      "--config=playwright.training.config.ts",
      "--project=training-chromium",
      "--retries=0",
      "--reporter=list,json,html",
      `--output=${join(runRoot, "test-results")}`,
    ],
    {
      stdio: "inherit",
      shell: process.platform === "win32",
      env: {
        ...process.env,
        PLAYWRIGHT_TEST_ROOT: "",
        PLAYWRIGHT_JSON_OUTPUT_FILE: resolve(runRoot, "report.json"),
        PLAYWRIGHT_HTML_OUTPUT_DIR: resolve(runRoot, "report"),
        PLAYWRIGHT_HTML_OPEN: "never",
      },
    },
  );
  if (result.error) throw result.error;
  verifyExpectedFailure(runRoot, result.status);
  console.log("Expected failure and evidence contract passed.");
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) run();
