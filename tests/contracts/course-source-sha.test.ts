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
// Git sees the same HEAD here without inheriting a learner copy's root manifest.
const sourceCheckout = __dirname;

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
    const sha = resolveCourseSourceSha(sourceCheckout, env);
    expect(sha).toBe(expected);
    expect(resolveCourseSourceSha(gitFreeRoot, { ...env, [COURSE_SOURCE_SHA_ENV]: sha })).toBe(
      expected,
    );
  });

  it("uses the PR head rather than the temporary checkout's HEAD", () => {
    const head = "a".repeat(40);
    fs.writeFileSync(eventPath, JSON.stringify({ pull_request: { head: { sha: head } } }));
    const env = { GITHUB_EVENT_PATH: eventPath };
    expect(resolveCourseSourceSha(sourceCheckout, env)).toBe(head);
    const explicit = "e".repeat(40);
    expect(resolveCourseSourceSha(gitFreeRoot, { ...env, COURSE_SOURCE_SHA: explicit })).toBe(
      explicit,
    );
  });

  it("keeps the distribution SHA for a validated Training Copy, not the learner PR", () => {
    const workflows = path.join(gitFreeRoot, ".github", "workflows");
    const templates = path.join(gitFreeRoot, "training", "github-actions");
    fs.cpSync(path.join(repositoryRoot, "training", "github-actions"), templates, {
      recursive: true,
    });
    fs.mkdirSync(workflows, { recursive: true });
    for (const name of ["training-ci.yml", "training-native-ci.yml"]) {
      fs.copyFileSync(path.join(templates, name), path.join(workflows, name));
    }
    const sourceSha = "b".repeat(40);
    const learnerSha = "c".repeat(40);
    const manifest = path.join(gitFreeRoot, "training-copy-source.json");
    fs.writeFileSync(eventPath, JSON.stringify({ pull_request: { head: { sha: learnerSha } } }));
    const learnerPr = { GITHUB_EVENT_PATH: eventPath };
    expect(() => resolveCourseSourceSha(gitFreeRoot, learnerPr)).toThrow("manifest");

    fs.writeFileSync(manifest, JSON.stringify({ sourceSha, resolvedSourceSha: sourceSha }));
    expect(resolveCourseSourceSha(gitFreeRoot, {})).toBe(sourceSha);
    expect(resolveCourseSourceSha(gitFreeRoot, learnerPr)).toBe(sourceSha);
    expect(resolveCourseSourceSha(gitFreeRoot, { COURSE_SOURCE_SHA: sourceSha })).toBe(sourceSha);
    expect(() => resolveCourseSourceSha(gitFreeRoot, { COURSE_SOURCE_SHA: learnerSha })).toThrow(
      "COURSE_SOURCE_SHA",
    );

    fs.writeFileSync(manifest, JSON.stringify({ sourceSha, resolvedSourceSha: learnerSha }));
    expect(() => resolveCourseSourceSha(gitFreeRoot, learnerPr)).toThrow(
      "manifest source SHA was not resolved exactly",
    );
  });

  it("rejects a stray manifest and a copy missing its manifest even with explicit provenance", () => {
    const env = { COURSE_SOURCE_SHA: "b".repeat(40) };
    const incomplete = path.join(gitFreeRoot, "incomplete");
    fs.mkdirSync(path.join(incomplete, ".github", "training-copy-source-workflows"), {
      recursive: true,
    });
    expect(() => resolveCourseSourceSha(incomplete, env)).toThrow("manifest");
    fs.writeFileSync(
      path.join(gitFreeRoot, "training-copy-source.json"),
      JSON.stringify({
        sourceSha: env.COURSE_SOURCE_SHA,
        resolvedSourceSha: env.COURSE_SOURCE_SHA,
      }),
    );
    expect(() => resolveCourseSourceSha(gitFreeRoot, env)).toThrow(".github/workflows is missing");
  });

  it("does not fall back when explicit provenance is invalid", () => {
    expect(() =>
      resolveCourseSourceSha(sourceCheckout, { [COURSE_SOURCE_SHA_ENV]: "main" }),
    ).toThrow("教材の配布元commit SHAを確定できません");
  });

  it("rejects missing provenance when the build directory has no Git metadata", () => {
    expect(() => resolveCourseSourceSha(gitFreeRoot, {})).toThrow();
  });
});
