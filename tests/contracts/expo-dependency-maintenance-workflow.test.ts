import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { parse as parseYaml } from "yaml";
import { describe, expect, it } from "vitest";

import {
  assertExpectedPullRequest,
  assertMajorMinorUnchanged,
  assertPackageChangeScope,
  assertRecommendedDependencyChanges,
  assertSelectedMaintenancePullRequest,
  decideMaintenanceAction,
  parseExpoInstallCheck,
  selectMaintenancePullRequest,
  syncFingerprintOverrideSelector,
  validateChangedFiles,
  verifyDependencyOverrides,
} from "../../scripts/expo-dependency-maintenance/maintenance.mjs";

function readRepoFile(path: string): string {
  return readFileSync(resolve(process.cwd(), path), "utf8").replace(/\r\n/g, "\n");
}

const repository = "ryu-yoshikawa-pro-vision/qa-training-store";
type WorkflowStep = {
  name?: string;
  if?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
};

type Workflow = {
  on: Record<string, unknown>;
  permissions: Record<string, unknown>;
  concurrency: Record<string, unknown>;
  jobs: {
    prepare: {
      permissions: Record<string, unknown>;
      outputs: Record<string, string>;
      steps: WorkflowStep[];
    };
    publish: {
      if?: string;
      needs: string[];
      permissions: Record<string, unknown>;
      steps: WorkflowStep[];
    };
  };
};

const workflow = parseYaml(
  readRepoFile(".github/workflows/expo-dependency-maintenance.yml"),
) as Workflow;
const ciWorkflow = parseYaml(readRepoFile(".github/workflows/ci.yml")) as {
  on: Record<string, unknown>;
};
const nativeWorkflow = parseYaml(readRepoFile(".github/workflows/native-ci.yml")) as {
  on: Record<string, unknown>;
};
const prepareSteps = workflow.jobs.prepare.steps;
const publishSteps = workflow.jobs.publish.steps;

function requiredStep(steps: WorkflowStep[], name: string): WorkflowStep {
  const step = steps.find((candidate) => candidate.name === name);
  if (!step) throw new Error(`Workflow step not found: ${name}`);
  return step;
}

function runOf(step: WorkflowStep): string {
  if (typeof step.run !== "string")
    throw new Error(`Workflow step has no run script: ${step.name}`);
  return step.run;
}

function withOf(step: WorkflowStep): Record<string, unknown> {
  if (!step.with) throw new Error(`Workflow step has no with configuration: ${step.name}`);
  return step.with;
}

function envOf(step: WorkflowStep): Record<string, string> {
  if (!step.env) throw new Error(`Workflow step has no environment: ${step.name}`);
  return step.env;
}

function pr(overrides: Record<string, unknown> = {}) {
  return {
    number: 229,
    state: "OPEN",
    baseRefName: "main",
    headRefName: "automation/expo-compatible-dependencies-45207126924-1",
    headRefOid: "a".repeat(40),
    headRepository: { nameWithOwner: repository },
    isCrossRepository: false,
    author: { login: "github-actions[bot]" },
    ...overrides,
  };
}

type PackageManifest = {
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  pnpm: {
    overrides: Record<string, string>;
    packageExtensions: Record<string, { peerDependencies: Record<string, string> }>;
  };
  scripts: Record<string, string>;
  [key: string]: unknown;
};

function manifest(overrides: Record<string, unknown> = {}): PackageManifest {
  return {
    dependencies: {
      expo: "~57.0.33",
      "react-native": "0.86.3",
      "expo-constants": "57.0.25",
      ...((overrides.dependencies as Record<string, string> | undefined) ?? {}),
    },
    devDependencies: { vitest: "4.1.11" },
    pnpm: {
      overrides: {
        "expo-constants": "57.0.25",
        "@expo/fingerprint@0.20.16>minimatch": "11.0.5",
        "minimatch@3.1.5>brace-expansion": "1.1.21",
        ...((overrides.overrides as Record<string, string> | undefined) ?? {}),
      },
      packageExtensions: { example: { peerDependencies: { react: "*" } } },
    },
    scripts: { test: "vitest run" },
    ...Object.fromEntries(
      Object.entries(overrides).filter(([key]) => key !== "dependencies" && key !== "overrides"),
    ),
  };
}

type LockfileFixture = {
  overrides: Record<string, string>;
  snapshots: Record<string, { dependencies: Record<string, string> }>;
};

function lockfile(fingerprintVersion = "0.20.17", minimatchVersion = "10.2.6"): LockfileFixture {
  return {
    overrides: {
      "expo-constants": "57.0.25",
      "@expo/fingerprint@0.20.16>minimatch": "11.0.5",
      "minimatch@3.1.5>brace-expansion": "1.1.21",
    },
    snapshots: {
      [`@expo/fingerprint@${fingerprintVersion}`]: {
        dependencies: { minimatch: minimatchVersion },
      },
    },
  };
}

describe("Expo dependency maintenance workflow contracts", () => {
  it("keeps schedule/manual-main triggers, immutable workflow source, and read-only prepare permissions", () => {
    expect(workflow.on.schedule).toEqual([{ cron: "0 8 * * *", timezone: "Asia/Tokyo" }]);
    expect(workflow.on.workflow_dispatch).toBeDefined();
    expect(workflow.on.pull_request).toBeUndefined();
    expect(workflow.on.push).toBeUndefined();
    expect(workflow.permissions).toEqual({});
    expect(workflow.concurrency).toEqual({
      group: "expo-dependency-maintenance",
      "cancel-in-progress": false,
    });
    expect(workflow.jobs.prepare.permissions).toEqual({
      contents: "read",
      "pull-requests": "read",
    });
    expect(requiredStep(prepareSteps, "Reject non-main manual execution").if).toContain(
      "github.ref != 'refs/heads/main'",
    );
    expect(withOf(requiredStep(prepareSteps, "Checkout immutable workflow source"))).toMatchObject({
      ref: "${{ github.sha }}",
      "persist-credentials": false,
    });
    expect(
      withOf(requiredStep(prepareSteps, "Checkout the exact dependency target")),
    ).toMatchObject({
      ref: "${{ steps.target.outputs.target_sha }}",
      path: "target",
      "persist-credentials": false,
    });
    expect(
      runOf(requiredStep(prepareSteps, "Install target dependencies without lifecycle scripts")),
    ).toContain("env -i");
    expect(runOf(requiredStep(prepareSteps, "Synchronize repository Expo overrides"))).toContain(
      "env -i",
    );
    expect(workflow.concurrency["cancel-in-progress"]).toBe(false);
  });

  it("uses the same Expo update path for a missing or existing canonical PR", () => {
    const actions = [
      ["main", "compatible", "noop"],
      ["main", "mismatch", "create-new"],
      ["existing", "compatible", "noop"],
      ["existing", "mismatch", "update-existing"],
    ] as const;
    for (const [targetKind, state, expected] of actions) {
      expect(decideMaintenanceAction(targetKind, state)).toBe(expected);
    }
    expect(() => decideMaintenanceAction("untrusted", "mismatch")).toThrow(
      "target kind is invalid",
    );

    const updateSteps = [
      "Install target dependencies without lifecycle scripts",
      "Capture target Expo and React Native major.minor",
      "Check remote Expo-compatible dependency recommendations",
      "Decide whether a dependency update is needed",
      "Fix compatible Expo dependencies",
      "Synchronize repository Expo overrides",
      "Regenerate lockfile after override synchronization",
      "Verify Expo and React Native major.minor guard",
      "Reinstall fixed dependencies from the lockfile",
      "Recheck remote Expo-compatible dependency recommendations",
      "Verify prepared package and lockfile state",
    ];
    const positions = updateSteps.map((name) =>
      prepareSteps.findIndex((step) => step.name === name),
    );
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((left, right) => left - right));
    expect(requiredStep(prepareSteps, "Fix compatible Expo dependencies").if).toContain(
      "action != 'noop'",
    );
  });

  it("selects only one canonical same-repository PR and rejects ambiguous or untrusted candidates", () => {
    const legacy = pr();
    const appAuthored = pr({ author: { login: "opencode-agent[bot]" } });
    expect(selectMaintenancePullRequest([legacy], repository).candidate).toEqual(legacy);
    expect(selectMaintenancePullRequest([appAuthored], repository).candidate).toEqual(appAuthored);
    expect(selectMaintenancePullRequest([], repository).candidate).toBeNull();

    const fork = pr({
      number: 230,
      isCrossRepository: true,
      headRepository: { nameWithOwner: "contributor/qa-training-store" },
      author: { login: "contributor" },
    });
    const ignoredFork = selectMaintenancePullRequest([fork], repository);
    expect(ignoredFork.candidate).toBeNull();
    expect(ignoredFork.ignoredForks).toEqual([230]);

    expect(
      selectMaintenancePullRequest([pr({ baseRefName: "release" })], repository).candidate,
    ).toBeNull();
    expect(() => selectMaintenancePullRequest([legacy, pr({ number: 231 })], repository)).toThrow(
      "refusing to choose one",
    );
    expect(() =>
      selectMaintenancePullRequest(
        [pr({ headRefName: "automation/expo-compatible-dependencies-manual" })],
        repository,
      ),
    ).toThrow("Untrusted same-repository");
    expect(() =>
      selectMaintenancePullRequest([pr({ author: { login: "another-user" } })], repository),
    ).toThrow("Untrusted same-repository");
    expect(() =>
      selectMaintenancePullRequest(
        Array.from({ length: 1000 }, () => pr()),
        repository,
      ),
    ).toThrow("1000-item limit");
  });

  it("revalidates an existing PR's number, branch, identity, and exact HEAD SHA", () => {
    const selected = pr();
    expect(
      assertExpectedPullRequest(
        selected,
        { number: selected.number, branch: selected.headRefName, headSha: selected.headRefOid },
        repository,
      ),
    ).toEqual(selected);
    expect(() =>
      assertExpectedPullRequest(
        selected,
        { number: 229, branch: selected.headRefName, headSha: "b".repeat(40) },
        repository,
      ),
    ).toThrow("head changed");
    expect(() =>
      assertExpectedPullRequest(
        { ...selected, state: "CLOSED" },
        { number: 229, branch: selected.headRefName, headSha: selected.headRefOid },
        repository,
      ),
    ).toThrow("no longer open");
  });

  it("reselects the unique open maintenance PR and rejects publish-time candidate races", () => {
    const selected = pr();
    const expected = {
      number: selected.number,
      branch: selected.headRefName,
      headSha: selected.headRefOid,
    };
    expect(assertSelectedMaintenancePullRequest([selected], expected, repository)).toEqual(
      selected,
    );
    expect(() =>
      assertSelectedMaintenancePullRequest(
        [selected, pr({ number: 231, headRefName: "automation/expo-compatible-dependencies-8-1" })],
        expected,
        repository,
      ),
    ).toThrow("refusing to choose one");
    expect(() => assertSelectedMaintenancePullRequest([], expected, repository)).toThrow(
      "no longer open",
    );
    expect(() =>
      assertSelectedMaintenancePullRequest(
        [selected],
        { ...expected, headSha: "b".repeat(40) },
        repository,
      ),
    ).toThrow("head changed");
  });

  it("uses Expo CLI structured JSON to distinguish mismatch from operational failure", () => {
    expect(
      parseExpoInstallCheck({
        exitCode: 0,
        stdout: '{"dependencies":[],"upToDate":true}',
        stderr: "",
      }),
    ).toEqual({ state: "compatible", needsFix: false, recommendations: [] });
    expect(
      parseExpoInstallCheck({
        exitCode: 1,
        stdout:
          '{"dependencies":[{"packageName":"expo","packageType":"dependencies"},{"packageName":"@types/react","packageType":"devDependencies"}],"upToDate":false}',
        stderr: "",
      }),
    ).toEqual({
      state: "mismatch",
      needsFix: true,
      recommendations: [
        { packageName: "expo", packageType: "dependencies" },
        { packageName: "@types/react", packageType: "devDependencies" },
      ],
    });

    expect(() =>
      parseExpoInstallCheck({
        exitCode: 0,
        stdout: 'Networking has been disabled\n{"dependencies":[],"upToDate":true}',
        stderr: "Unable to reach well-known versions endpoint",
      }),
    ).toThrow("emitted diagnostics");
    expect(() =>
      parseExpoInstallCheck({ exitCode: 1, stdout: "network request failed", stderr: "" }),
    ).toThrow("standalone structured JSON");
    expect(() =>
      parseExpoInstallCheck({
        exitCode: 2,
        stdout: '{"dependencies":[],"upToDate":true}',
        stderr: "",
      }),
    ).toThrow("exit code and structured result disagree");
    expect(() =>
      parseExpoInstallCheck({
        exitCode: 1,
        stdout:
          '{"dependencies":[{"packageName":"expo","packageType":"optionalDependencies"}],"upToDate":false}',
        stderr: "",
      }),
    ).toThrow("unsupported packageType");
  });

  it("requires direct dependency changes to exactly match Expo recommendations", () => {
    const before = manifest();
    const recommendation = [{ packageType: "dependencies", packageName: "expo" }];
    const recommendedPatch = manifest({ dependencies: { expo: "~57.0.34" } });
    expect(assertRecommendedDependencyChanges(before, recommendedPatch, recommendation)).toEqual(
      recommendation,
    );

    const unrelatedPatch = manifest({
      dependencies: { expo: "~57.0.34", "react-native": "0.86.4" },
    });
    expect(() =>
      assertRecommendedDependencyChanges(before, unrelatedPatch, recommendation),
    ).toThrow("do not exactly match");
    expect(() =>
      assertRecommendedDependencyChanges(before, recommendedPatch, [
        { packageType: "dependencies", packageName: "react-native" },
      ]),
    ).toThrow("do not exactly match");
  });

  it("keeps Expo and React Native major.minor fixed while allowing compatible patches", () => {
    const before = manifest();
    const patchUpdate = manifest({ dependencies: { expo: "~57.0.34" } });
    expect(assertMajorMinorUnchanged(before, patchUpdate)).toEqual({
      expo: "57.0",
      reactNative: "0.86",
    });
    expect(() =>
      assertMajorMinorUnchanged(before, manifest({ dependencies: { expo: "~58.0.1" } })),
    ).toThrow("Expo major.minor changed");
    expect(() =>
      assertMajorMinorUnchanged(before, manifest({ dependencies: { "react-native": "0.87.0" } })),
    ).toThrow("React Native major.minor changed");
  });

  it("keeps the exact fingerprint security override aligned to the resolved package patch", () => {
    const packageJson = manifest();
    const resolvedLock = lockfile();
    const result = syncFingerprintOverrideSelector(packageJson, resolvedLock);
    expect(result).toEqual({ changed: true, selector: "@expo/fingerprint@0.20.17>minimatch" });
    expect(packageJson.pnpm.overrides).toMatchObject({
      "@expo/fingerprint@0.20.17>minimatch": "11.0.5",
      "expo-constants": "57.0.25",
    });

    resolvedLock.overrides = structuredClone(packageJson.pnpm.overrides);
    const fingerprintSnapshot = resolvedLock.snapshots["@expo/fingerprint@0.20.17"];
    if (!fingerprintSnapshot) throw new Error("Fingerprint lock snapshot is missing");
    fingerprintSnapshot.dependencies.minimatch = "11.0.5";
    expect(verifyDependencyOverrides(packageJson, resolvedLock)).toBe(true);
    expect(syncFingerprintOverrideSelector(packageJson, resolvedLock).changed).toBe(false);

    expect(() =>
      syncFingerprintOverrideSelector(
        manifest({ overrides: { "@expo/fingerprint@0.20.16>minimatch": "10.2.6" } }),
        resolvedLock,
      ),
    ).toThrow("must remain 11.0.5");
    expect(() =>
      syncFingerprintOverrideSelector(packageJson, {
        ...resolvedLock,
        snapshots: {
          ...resolvedLock.snapshots,
          "@expo/fingerprint@0.20.18": { dependencies: { minimatch: "10.2.6" } },
        },
      }),
    ).toThrow("exactly one resolved");
    expect(() => validateChangedFiles(["package.json", "scripts/changed.mjs"])).toThrow(
      "Unexpected dependency maintenance file changes",
    );
    expect(validateChangedFiles(["pnpm-lock.yaml", "package.json", "package.json"])).toEqual([
      "package.json",
      "pnpm-lock.yaml",
    ]);
  });

  it("rejects package metadata changes outside Expo dependency and repository override fields", () => {
    const before = manifest();
    const after = manifest({ dependencies: { expo: "~57.0.34" } });
    after.pnpm.overrides["@expo/fingerprint@0.20.17>minimatch"] = "11.0.5";
    delete after.pnpm.overrides["@expo/fingerprint@0.20.16>minimatch"];
    expect(assertPackageChangeScope(before, after)).toBe(true);

    const scriptChange = manifest({
      dependencies: { expo: "~57.0.34" },
      scripts: { test: "malicious" },
    });
    expect(() => assertPackageChangeScope(before, scriptChange)).toThrow("outside dependencies");
    const overrideChange = manifest({
      dependencies: { expo: "~57.0.34" },
      overrides: {
        "@expo/fingerprint@0.20.17>minimatch": "11.0.5",
        "minimatch@3.1.5>brace-expansion": "1.1.22",
      },
    });
    expect(() => assertPackageChangeScope(before, overrideChange)).toThrow(
      "unrelated pnpm override",
    );
  });

  it("keeps the publish-only OpenCode App OIDC path and ordinary PR event trigger", () => {
    expect(workflow.jobs.publish.if).toBe("needs.prepare.outputs.changed == 'true'");
    expect(workflow.jobs.publish.needs).toEqual(["prepare"]);
    expect(workflow.jobs.publish.permissions).toEqual({
      contents: "read",
      "pull-requests": "read",
      "id-token": "write",
    });
    expect(workflow.jobs.prepare.permissions).not.toHaveProperty("id-token");
    expect(JSON.stringify(workflow.jobs)).not.toMatch(
      /actions:\s*write|gh workflow run|workflow_dispatch.*ci\.yml/i,
    );
    const publish = requiredStep(
      publishSteps,
      "Exchange OIDC assertion for a short-lived GitHub App token and publish",
    );
    const publishRun = runOf(publish);
    expect(publishRun).toContain("audience=opencode-github-action");
    expect(publishRun).toContain("https://api.opencode.ai/exchange_github_app_token");
    expect(publishRun).toContain("::add-mask::$oidc_token");
    expect(publishRun).toContain("::add-mask::$installation_token");
    expect(publishRun).toContain('git push origin "HEAD:refs/heads/$branch"');
    expect(publishRun).not.toMatch(/git push[^\n]*(--force|force-with-lease)/);
    expect(publishRun).toContain("gh pr create");
    expect(publishRun).toContain("assert-selected-pr");
    expect(publishRun.indexOf("assert-selected-pr")).toBeLessThan(
      publishRun.indexOf("git push origin"),
    );
    expect(JSON.stringify(workflow.jobs)).not.toContain("contents: write");

    const publishRechecks = [
      requiredStep(publishSteps, "Revalidate target PR or main before checkout"),
      requiredStep(publishSteps, "Revalidate target immediately before push"),
      publish,
    ];
    for (const recheck of publishRechecks) {
      expect(envOf(recheck).WORKFLOW_SHA).toBe("${{ github.sha }}");
      expect(runOf(recheck)).toContain('TARGET_SHA" != "$WORKFLOW_SHA');
      expect(runOf(recheck)).toContain('TARGET_MAIN_SHA" != "$WORKFLOW_SHA');
    }
    for (const recheck of publishRechecks.slice(0, 2)) {
      expect(runOf(recheck)).toContain("assert-selected-pr");
      expect(runOf(recheck)).toContain('TARGET_KIND" == "main');
    }

    expect(Object.hasOwn(ciWorkflow.on, "pull_request")).toBe(true);
    expect(Object.hasOwn(nativeWorkflow.on, "pull_request")).toBe(true);
  });

  it("validates only the new package and lockfile delta and preserves existing target history", () => {
    expect(withOf(requiredStep(prepareSteps, "Checkout the exact dependency target")).ref).toBe(
      "${{ steps.target.outputs.target_sha }}",
    );
    expect(
      withOf(requiredStep(prepareSteps, "Checkout the exact dependency target"))[
        "persist-credentials"
      ],
    ).toBe(false);
    const diffRun = runOf(
      requiredStep(prepareSteps, "Check dependency diff and allowlist new changes"),
    );
    expect(diffRun).toContain("git diff --name-only -z HEAD");
    expect(diffRun).toContain("git ls-files --others --exclude-standard -z");
    const applyRun = runOf(requiredStep(publishSteps, "Apply only validated dependency files"));
    expect(applyRun).toContain("package.json");
    expect(applyRun).toContain("pnpm-lock.yaml");
    const commitRun = runOf(requiredStep(publishSteps, "Commit only package and lockfile changes"));
    expect(commitRun).toContain("git add -- package.json pnpm-lock.yaml");
    expect(commitRun).toContain("git rev-parse HEAD^");
    expect(commitRun).toContain("EXPECTED_TARGET_SHA");
    expect(commitRun).not.toContain("git reset");
    expect(commitRun).not.toContain("git rebase");
    expect(commitRun).not.toContain("git clean");
  });

  it("passes the structured recommendation set through prepared and publish validation", () => {
    expect(workflow.jobs.prepare.outputs.recommendations).toBe(
      "${{ steps.expo_check.outputs.recommendations }}",
    );
    const recommendationCheck = requiredStep(
      prepareSteps,
      "Check remote Expo-compatible dependency recommendations",
    );
    expect(runOf(recommendationCheck)).toContain("parse-check");
    expect(runOf(recommendationCheck)).not.toContain('>> "$GITHUB_OUTPUT"');
    expect(runOf(recommendationCheck)).toContain("EXPO_NO_CACHE=1");

    const preparedValidation = requiredStep(
      prepareSteps,
      "Verify prepared package and lockfile state",
    );
    expect(envOf(preparedValidation).RECOMMENDATIONS_JSON).toBe(
      "${{ steps.expo_check.outputs.recommendations }}",
    );
    expect(runOf(preparedValidation)).toContain("validate-prepared");
    const postCheck = requiredStep(
      prepareSteps,
      "Recheck remote Expo-compatible dependency recommendations",
    );
    expect(runOf(postCheck)).toContain("EXPO_NO_CACHE=1");

    const artifactValidation = requiredStep(
      publishSteps,
      "Verify target HEAD and artifact integrity",
    );
    expect(envOf(artifactValidation).RECOMMENDATIONS_JSON).toBe(
      "${{ needs.prepare.outputs.recommendations }}",
    );
    expect(runOf(artifactValidation)).toContain("validate-artifact");
  });
});
