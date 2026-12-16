import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyExpectedFailure } from "../../scripts/training/run-expected-failure";

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "training-expected-failure-"));
  const results = join(root, "test-results");
  mkdirSync(results);
  mkdirSync(join(root, "report"));
  const html = join(root, "report", "index.html");
  const trace = join(results, "trace.zip");
  const screenshot = join(results, "screenshot.png");
  const video = join(results, "video.webm");
  for (const path of [html, trace, screenshot, video]) writeFileSync(path, "example");
  const error = { message: "Error: [training:expected-failure] 演習用に意図的に失敗します" };
  const result = {
    retry: 0,
    status: "failed",
    error,
    errors: [error],
    attachments: [
      { name: "trace", path: trace },
      { name: "screenshot", path: screenshot },
      { name: "video", path: video },
    ],
  };
  const test = {
    projectName: "training-chromium",
    expectedStatus: "passed",
    status: "unexpected",
    results: [result],
  };
  const spec = { file: "failure-exercises/expected-failure.spec.ts", tests: [test] };
  const report = { suites: [{ specs: [spec] }], errors: [] as { message: string }[] };
  const verify = (exitCode: number | null = 1) => {
    writeFileSync(join(root, "report.json"), JSON.stringify(report));
    verifyExpectedFailure(root, exitCode);
  };
  return { root, html, trace, screenshot, video, report, spec, test, result, verify };
}

describe("training:web:check-expected-failure", () => {
  let run: ReturnType<typeof fixture>;
  beforeEach(() => {
    run = fixture();
  });
  afterEach(() => rmSync(run.root, { force: true, recursive: true }));

  it("accepts only the intended assertion and its four non-empty evidence files", () => {
    expect(() => run.verify()).not.toThrow();
  });

  it.each([0, 2, null])("rejects an unexpected exit code %s", (code) => {
    expect(() => run.verify(code)).toThrow();
  });

  it("does not count the marker inside a navigation error code frame", () => {
    run.result.error.message =
      "Error: page.goto failed\n> expect(true, '[training:expected-failure]')";
    expect(() => run.verify()).toThrow(/intended exercise/);
  });

  it.each(["skipped", "passed", "timedOut", "interrupted"])("rejects %s", (status) => {
    run.result.status = status;
    expect(() => run.verify()).toThrow(/intended exercise/);
  });

  it("rejects Playwright expected failures rather than treating them as this exercise", () => {
    run.test.expectedStatus = "failed";
    run.test.status = "expected";
    expect(() => run.verify()).toThrow(/intended exercise/);
  });

  it("rejects a second failure in the same attempt", () => {
    run.result.errors.push({ message: "fixture teardown failed" });
    expect(() => run.verify()).toThrow(/intended exercise/);
  });

  it("rejects a run-level error even when the intended assertion failed", () => {
    run.report.errors.push({ message: "teardown failed" });
    expect(() => run.verify()).toThrow(/intended exercise/);
  });

  it("does not combine several attempts into one failure", () => {
    run.test.results.push({ ...run.result, retry: 1 });
    expect(() => run.verify()).toThrow(/intended exercise/);
  });

  it("rejects multiple tests in a single spec", () => {
    run.spec.tests.push({ ...run.test, projectName: "training-mobile-chromium" });
    expect(() => run.verify()).toThrow(/intended exercise/);
  });

  it.each(["trace", "screenshot", "video", "html"] as const)("rejects an empty %s", (key) => {
    writeFileSync(run[key], "");
    expect(() => run.verify()).toThrow(/evidence is missing/);
  });

  it("rejects a stale trace even when a new, unrelated zip is present", () => {
    const priorTrace = join(run.root, "previous.zip");
    writeFileSync(priorTrace, "old trace");
    run.result.attachments[0]!.path = priorTrace;
    expect(() => run.verify()).toThrow(/missing: trace/);
  });
});
