import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  COURSE_SOURCE_SHA_ENV,
  resolveCourseSourceSha,
} from "../../scripts/docs/course-source-sha";

const repositoryRoot = path.resolve(__dirname, "../..");

describe("course source commit provenance", () => {
  let gitFreeRoot: string;
  let eventPath: string;

  beforeEach(() => {
    gitFreeRoot = fs.mkdtempSync(path.join(os.tmpdir(), "course-source-sha-"));
    eventPath = path.join(gitFreeRoot, "event.json");
  });
  afterEach(() => fs.rmSync(gitFreeRoot, { recursive: true, force: true }));

  it("captures checkout HEAD for a push and uses it in the Git-free build", () => {
    fs.writeFileSync(eventPath, JSON.stringify({ ref: "refs/heads/main" }));
    const env = { GITHUB_EVENT_PATH: eventPath };
    const expected = execFileSync("git", ["rev-parse", "--verify", "HEAD"], {
      cwd: repositoryRoot,
      encoding: "utf8",
    }).trim();
    const sha = resolveCourseSourceSha(repositoryRoot, env);
    expect(sha).toBe(expected);
    expect(resolveCourseSourceSha(gitFreeRoot, { ...env, [COURSE_SOURCE_SHA_ENV]: sha })).toBe(
      expected,
    );
  });

  it("uses the PR head rather than the temporary checkout's HEAD", () => {
    const head = "a".repeat(40);
    fs.writeFileSync(eventPath, JSON.stringify({ pull_request: { head: { sha: head } } }));
    expect(resolveCourseSourceSha(repositoryRoot, { GITHUB_EVENT_PATH: eventPath })).toBe(head);
  });

  it("does not fall back when explicit provenance is invalid", () => {
    expect(() =>
      resolveCourseSourceSha(repositoryRoot, { [COURSE_SOURCE_SHA_ENV]: "main" }),
    ).toThrow("教材の配布元commit SHAを確定できません");
  });

  it("rejects missing provenance when the build directory has no Git metadata", () => {
    expect(() => resolveCourseSourceSha(gitFreeRoot, {})).toThrow();
  });
});
