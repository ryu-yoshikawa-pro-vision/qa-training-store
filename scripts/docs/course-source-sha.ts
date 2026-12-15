import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { trainingCopySourceShaIfPresent } from "../training/validate-training-copy";

export const COURSE_SOURCE_SHA_ENV = "COURSE_SOURCE_SHA";

export function resolveCourseSourceSha(
  rootDir: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  // A disposable build has no .git. Its caller passes the resolved SHA.
  let sha = env[COURSE_SOURCE_SHA_ENV];
  // A Training Copy's HEAD and pull requests belong to the learner, not the source repository.
  const sourceSha = trainingCopySourceShaIfPresent(rootDir);
  if (sourceSha !== undefined) {
    if (sha !== undefined && sha !== sourceSha)
      throw new Error("Training Copy の配布元と COURSE_SOURCE_SHA が一致しません");
    return sourceSha;
  }
  const eventPath = env.GITHUB_EVENT_PATH;
  if (sha === undefined && eventPath) {
    // A PR checkout can be a temporary merge commit. Link to the PR head.
    const event = JSON.parse(fs.readFileSync(eventPath, "utf8")) as {
      pull_request?: { head?: { sha?: string } };
    };
    sha = event.pull_request?.head?.sha;
  }
  sha ??= execFileSync("git", ["rev-parse", "--verify", "HEAD"], {
    cwd: rootDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  if (typeof sha !== "string" || !/^[a-f0-9]{40}$/.test(sha))
    throw new Error("教材の配布元commit SHAを確定できません");
  return sha;
}
