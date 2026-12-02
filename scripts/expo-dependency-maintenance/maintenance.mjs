import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";

export const MAINTENANCE_BRANCH_PREFIX = "automation/expo-compatible-dependencies-";
export const MAINTENANCE_BRANCH_PATTERN =
  /^automation\/expo-compatible-dependencies-[0-9]+-[0-9]+$/;
export const FINGERPRINT_OVERRIDE_VERSION = "11.0.5";

const EXPECTED_FINGERPRINT_OVERRIDE = /^@expo\/fingerprint@\d+\.\d+\.\d+>minimatch$/;
const FINGERPRINT_SNAPSHOT = /^@expo\/fingerprint@(\d+\.\d+\.\d+)$/;
const COMMIT_SHA = /^[0-9a-f]{40}$/;
const TRUSTED_MAINTENANCE_AUTHORS = new Set(["github-actions[bot]", "opencode-agent[bot]"]);
const DEPENDENCY_PACKAGE_TYPES = new Set(["dependencies", "devDependencies"]);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function loginOf(author) {
  return typeof author === "string" ? author : author?.login;
}

function repositoryNameOf(repository) {
  if (typeof repository === "string") return repository;
  return repository?.nameWithOwner;
}

function validPullRequestIdentity(pr, repository) {
  return (
    Number.isSafeInteger(pr.number) &&
    pr.number > 0 &&
    pr.state === "OPEN" &&
    pr.baseRefName === "main" &&
    typeof pr.headRefName === "string" &&
    MAINTENANCE_BRANCH_PATTERN.test(pr.headRefName) &&
    pr.isCrossRepository === false &&
    repositoryNameOf(pr.headRepository) === repository &&
    TRUSTED_MAINTENANCE_AUTHORS.has(loginOf(pr.author)) &&
    typeof pr.headRefOid === "string" &&
    COMMIT_SHA.test(pr.headRefOid)
  );
}

export function selectMaintenancePullRequest(pullRequests, repository) {
  assert(Array.isArray(pullRequests), "Pull request listing must be a JSON array");
  assert(typeof repository === "string" && repository.includes("/"), "Repository is invalid");
  assert(
    pullRequests.length < 1000,
    "The open pull request listing reached its 1000-item limit; refusing an incomplete selection",
  );

  const ignoredForks = [];
  const candidates = [];

  for (const pullRequest of pullRequests) {
    const branch = pullRequest?.headRefName;
    if (typeof branch !== "string" || !branch.startsWith(MAINTENANCE_BRANCH_PREFIX)) continue;
    if (pullRequest.state !== "OPEN" || pullRequest.baseRefName !== "main") continue;

    if (pullRequest.isCrossRepository === true) {
      ignoredForks.push(pullRequest.number);
      continue;
    }

    assert(
      validPullRequestIdentity(pullRequest, repository),
      `Untrusted same-repository Expo maintenance PR candidate #${String(pullRequest.number)}; refusing to check out or update it`,
    );
    candidates.push(pullRequest);
  }

  assert(
    candidates.length <= 1,
    `Found ${candidates.length} canonical Expo maintenance PR candidates; refusing to choose one`,
  );

  return { candidate: candidates[0] ?? null, ignoredForks };
}

export function assertExpectedPullRequest(pullRequest, expected, repository) {
  assert(
    validPullRequestIdentity(pullRequest, repository),
    "The Expo maintenance pull request is no longer open or no longer has its trusted identity",
  );
  assert(pullRequest.number === expected.number, "The Expo maintenance PR number changed");
  assert(pullRequest.headRefName === expected.branch, "The Expo maintenance branch changed");
  assert(pullRequest.headRefOid === expected.headSha, "The Expo maintenance PR head changed");
  return pullRequest;
}

export function assertSelectedMaintenancePullRequest(pullRequests, expected, repository) {
  const { candidate } = selectMaintenancePullRequest(pullRequests, repository);
  assert(candidate !== null, "The canonical Expo maintenance PR is no longer open");
  return assertExpectedPullRequest(candidate, expected, repository);
}

export function majorMinor(version, packageName) {
  assert(typeof version === "string" && version.trim() !== "", `${packageName} is missing`);
  const values = [...version.matchAll(/(?:^|[^\d])(\d+)\.(\d+)/g)].map(
    ([, major, minor]) => `${major}.${minor}`,
  );
  const unique = [...new Set(values)];
  assert(unique.length === 1, `${packageName} major.minor is not unique: ${version}`);
  return unique[0];
}

export function readExpoMajorMinor(packageJson) {
  const dependencies = packageJson?.dependencies ?? {};
  return {
    expo: majorMinor(dependencies.expo, "expo"),
    reactNative: majorMinor(dependencies["react-native"], "react-native"),
  };
}

export function assertMajorMinorUnchanged(before, after) {
  const expected = readExpoMajorMinor(before);
  const actual = readExpoMajorMinor(after);
  assert(
    actual.expo === expected.expo,
    `Expo major.minor changed from ${expected.expo} to ${actual.expo}`,
  );
  assert(
    actual.reactNative === expected.reactNative,
    `React Native major.minor changed from ${expected.reactNative} to ${actual.reactNative}`,
  );
  return actual;
}

export function parseExpoInstallCheck({ exitCode, stdout, stderr }) {
  assert(Number.isInteger(exitCode), "Expo install check did not provide an exit code");
  assert(typeof stdout === "string", "Expo install check stdout is missing");
  assert(typeof stderr === "string", "Expo install check stderr is missing");
  assert(
    stderr.trim() === "",
    "Expo install check emitted diagnostics; refusing to treat the recommendation as current",
  );

  let result;
  try {
    result = JSON.parse(stdout.trim());
  } catch {
    throw new Error("Expo install check did not emit a standalone structured JSON result");
  }

  assert(
    result && typeof result === "object" && !Array.isArray(result),
    "Expo install check JSON is invalid",
  );
  assert(typeof result.upToDate === "boolean", "Expo install check JSON omitted upToDate");
  assert(Array.isArray(result.dependencies), "Expo install check JSON omitted dependencies");

  const recommendations = result.dependencies.map((dependency, index) => {
    assert(
      dependency && typeof dependency === "object" && !Array.isArray(dependency),
      `Expo install recommendation ${index} is invalid`,
    );
    assert(
      typeof dependency.packageName === "string" && dependency.packageName.trim() !== "",
      `Expo install recommendation ${index} omitted packageName`,
    );
    assert(
      DEPENDENCY_PACKAGE_TYPES.has(dependency.packageType),
      `Expo install recommendation ${index} has an unsupported packageType`,
    );
    return { packageType: dependency.packageType, packageName: dependency.packageName };
  });
  const recommendationKeys = recommendations.map(({ packageType, packageName }) =>
    JSON.stringify([packageType, packageName]),
  );
  assert(
    new Set(recommendationKeys).size === recommendationKeys.length,
    "Expo install check returned duplicate package recommendations",
  );

  if (exitCode === 0 && result.upToDate === true && result.dependencies.length === 0) {
    return { state: "compatible", needsFix: false, recommendations };
  }
  if (exitCode === 1 && result.upToDate === false && result.dependencies.length > 0) {
    return { state: "mismatch", needsFix: true, recommendations };
  }
  throw new Error(
    "Expo install check exit code and structured result disagree; refusing to continue",
  );
}

export function decideMaintenanceAction(targetKind, checkState) {
  assert(
    targetKind === "main" || targetKind === "existing",
    "Expo dependency target kind is invalid",
  );
  assert(checkState === "compatible" || checkState === "mismatch", "Expo check state is invalid");
  if (checkState === "compatible") return "noop";
  return targetKind === "existing" ? "update-existing" : "create-new";
}

export function syncFingerprintOverrideSelector(packageJson, lockfile) {
  const overrides = packageJson?.pnpm?.overrides;
  assert(overrides && typeof overrides === "object", "pnpm.overrides is missing");

  const currentEntries = Object.entries(overrides).filter(([selector]) =>
    EXPECTED_FINGERPRINT_OVERRIDE.test(selector),
  );
  assert(
    currentEntries.length === 1,
    "Expected exactly one version-scoped fingerprint/minimatch override",
  );
  assert(
    currentEntries[0][1] === FINGERPRINT_OVERRIDE_VERSION,
    `Fingerprint/minimatch override must remain ${FINGERPRINT_OVERRIDE_VERSION}`,
  );

  const snapshots = lockfile?.snapshots;
  assert(snapshots && typeof snapshots === "object", "pnpm lockfile snapshots are missing");
  const fingerprints = Object.entries(snapshots).filter(([snapshot]) =>
    FINGERPRINT_SNAPSHOT.test(snapshot),
  );
  assert(fingerprints.length === 1, "Expected exactly one resolved @expo/fingerprint version");
  assert(
    typeof fingerprints[0][1]?.dependencies?.minimatch === "string",
    "Resolved @expo/fingerprint snapshot does not declare minimatch",
  );

  const [, version] = FINGERPRINT_SNAPSHOT.exec(fingerprints[0][0]);
  const expectedSelector = `@expo/fingerprint@${version}>minimatch`;
  if (currentEntries[0][0] === expectedSelector)
    return { changed: false, selector: expectedSelector };

  const updatedOverrides = {};
  for (const [selector, value] of Object.entries(overrides)) {
    if (selector === currentEntries[0][0]) updatedOverrides[expectedSelector] = value;
    else updatedOverrides[selector] = value;
  }
  packageJson.pnpm.overrides = updatedOverrides;
  return { changed: true, selector: expectedSelector };
}

export function verifyDependencyOverrides(packageJson, lockfile) {
  const packageOverrides = packageJson?.pnpm?.overrides;
  const lockOverrides = lockfile?.overrides;
  assert(
    packageOverrides && typeof packageOverrides === "object",
    "package.json pnpm.overrides is missing",
  );
  assert(lockOverrides && typeof lockOverrides === "object", "pnpm lockfile overrides are missing");

  const packageKeys = Object.keys(packageOverrides).sort();
  const lockKeys = Object.keys(lockOverrides).sort();
  assert(
    JSON.stringify(packageKeys) === JSON.stringify(lockKeys),
    "package.json and pnpm-lock.yaml override selectors differ",
  );
  for (const key of packageKeys) {
    assert(packageOverrides[key] === lockOverrides[key], `Override value differs for ${key}`);
  }

  const directConstants = packageJson.dependencies?.["expo-constants"];
  if (Object.hasOwn(packageOverrides, "expo-constants")) {
    assert(
      typeof directConstants === "string" && packageOverrides["expo-constants"] === directConstants,
      "expo-constants direct dependency and override differ",
    );
  }

  const fingerprintEntries = Object.entries(packageOverrides).filter(([selector]) =>
    EXPECTED_FINGERPRINT_OVERRIDE.test(selector),
  );
  assert(fingerprintEntries.length === 1, "Expected exactly one fingerprint/minimatch override");
  assert(
    fingerprintEntries[0][1] === FINGERPRINT_OVERRIDE_VERSION,
    "Fingerprint security override changed",
  );

  const fingerprintSnapshots = Object.entries(lockfile.snapshots ?? {}).filter(([snapshot]) =>
    FINGERPRINT_SNAPSHOT.test(snapshot),
  );
  assert(fingerprintSnapshots.length === 1, "Expected exactly one fingerprint lock snapshot");
  const [, version] = FINGERPRINT_SNAPSHOT.exec(fingerprintSnapshots[0][0]);
  assert(
    fingerprintEntries[0][0] === `@expo/fingerprint@${version}>minimatch`,
    "Fingerprint override selector does not match its resolved lock version",
  );
  assert(
    fingerprintSnapshots[0][1]?.dependencies?.minimatch === FINGERPRINT_OVERRIDE_VERSION,
    `Fingerprint lock snapshot must use minimatch ${FINGERPRINT_OVERRIDE_VERSION}`,
  );
  return true;
}

export function validateChangedFiles(files) {
  assert(Array.isArray(files), "Changed file list must be an array");
  const changedFiles = [...new Set(files.filter(Boolean))].sort();
  const allowed = new Set(["package.json", "pnpm-lock.yaml"]);
  const unexpected = changedFiles.filter((file) => !allowed.has(file));
  assert(
    unexpected.length === 0,
    `Unexpected dependency maintenance file changes: ${unexpected.join(", ")}`,
  );
  return changedFiles;
}

function readPackageJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function readLockfile(path) {
  const requireFromTarget = createRequire(resolve(process.cwd(), "package.json"));
  const { parse } = requireFromTarget("yaml");
  return parse(readFileSync(path, "utf8"));
}

export function assertPackageChangeScope(before, after) {
  const allowedTopLevel = new Set(["dependencies", "devDependencies", "pnpm"]);
  const topLevelBefore = Object.fromEntries(
    Object.entries(before).filter(([key]) => !allowedTopLevel.has(key)),
  );
  const topLevelAfter = Object.fromEntries(
    Object.entries(after).filter(([key]) => !allowedTopLevel.has(key)),
  );
  assert(
    isDeepStrictEqual(topLevelBefore, topLevelAfter),
    "package.json changes outside dependencies and pnpm overrides are not allowed",
  );

  for (const field of ["dependencies", "devDependencies"]) {
    const beforeValues = before[field] ?? {};
    const afterValues = after[field] ?? {};
    assert(
      isDeepStrictEqual(Object.keys(beforeValues).sort(), Object.keys(afterValues).sort()),
      `package.json ${field} keys cannot be added or removed by Expo dependency maintenance`,
    );
  }

  const beforePnpm = before.pnpm ?? {};
  const afterPnpm = after.pnpm ?? {};
  const beforePnpmOutsideOverrides = Object.fromEntries(
    Object.entries(beforePnpm).filter(([key]) => key !== "overrides"),
  );
  const afterPnpmOutsideOverrides = Object.fromEntries(
    Object.entries(afterPnpm).filter(([key]) => key !== "overrides"),
  );
  assert(
    isDeepStrictEqual(beforePnpmOutsideOverrides, afterPnpmOutsideOverrides),
    "package.json pnpm settings outside overrides changed",
  );

  const beforeOverrides = beforePnpm.overrides ?? {};
  const afterOverrides = afterPnpm.overrides ?? {};
  const fixedKeys = (overrides) =>
    Object.fromEntries(
      Object.entries(overrides).filter(
        ([key]) => key !== "expo-constants" && !EXPECTED_FINGERPRINT_OVERRIDE.test(key),
      ),
    );
  assert(
    isDeepStrictEqual(fixedKeys(beforeOverrides), fixedKeys(afterOverrides)),
    "Expo dependency maintenance changed an unrelated pnpm override",
  );

  const fingerprintBefore = Object.entries(beforeOverrides).filter(([key]) =>
    EXPECTED_FINGERPRINT_OVERRIDE.test(key),
  );
  const fingerprintAfter = Object.entries(afterOverrides).filter(([key]) =>
    EXPECTED_FINGERPRINT_OVERRIDE.test(key),
  );
  assert(
    fingerprintBefore.length === 1 && fingerprintAfter.length === 1,
    "Fingerprint override is missing or ambiguous",
  );
  assert(
    fingerprintBefore[0][1] === FINGERPRINT_OVERRIDE_VERSION &&
      fingerprintAfter[0][1] === FINGERPRINT_OVERRIDE_VERSION,
    "Fingerprint override version changed",
  );

  const directConstants = after.dependencies?.["expo-constants"];
  if (Object.hasOwn(afterOverrides, "expo-constants")) {
    assert(
      typeof directConstants === "string" && afterOverrides["expo-constants"] === directConstants,
      "expo-constants direct dependency and override differ",
    );
  }
  return true;
}

export function assertRecommendedDependencyChanges(before, after, recommendations) {
  assert(Array.isArray(recommendations), "Expo recommendation set must be a JSON array");

  const normalizedRecommendations = recommendations.map((recommendation, index) => {
    assert(
      recommendation && typeof recommendation === "object" && !Array.isArray(recommendation),
      `Expo recommendation ${index} is invalid`,
    );
    assert(
      typeof recommendation.packageName === "string" && recommendation.packageName.trim() !== "",
      `Expo recommendation ${index} omitted packageName`,
    );
    assert(
      DEPENDENCY_PACKAGE_TYPES.has(recommendation.packageType),
      `Expo recommendation ${index} has an unsupported packageType`,
    );
    return { packageType: recommendation.packageType, packageName: recommendation.packageName };
  });
  const recommendationKeys = normalizedRecommendations.map(({ packageType, packageName }) =>
    JSON.stringify([packageType, packageName]),
  );
  assert(
    new Set(recommendationKeys).size === recommendationKeys.length,
    "Expo recommendation set contains duplicates",
  );

  const changedDependencies = [];
  for (const packageType of DEPENDENCY_PACKAGE_TYPES) {
    const beforeDependencies = before?.[packageType] ?? {};
    const afterDependencies = after?.[packageType] ?? {};
    assert(
      isDeepStrictEqual(
        Object.keys(beforeDependencies).sort(),
        Object.keys(afterDependencies).sort(),
      ),
      `package.json ${packageType} keys changed while applying Expo recommendations`,
    );
    for (const packageName of Object.keys(beforeDependencies)) {
      if (beforeDependencies[packageName] !== afterDependencies[packageName]) {
        changedDependencies.push({ packageType, packageName });
      }
    }
  }

  const sortSet = (items) =>
    [...items].sort(
      (left, right) =>
        left.packageType.localeCompare(right.packageType) ||
        left.packageName.localeCompare(right.packageName),
    );
  assert(
    isDeepStrictEqual(sortSet(changedDependencies), sortSet(normalizedRecommendations)),
    "Changed direct dependencies do not exactly match Expo's recommendations",
  );
  return changedDependencies;
}

function readRecommendationsJson(value) {
  assert(typeof value === "string" && value !== "", "Expo recommendation set is missing");
  let recommendations;
  try {
    recommendations = JSON.parse(value);
  } catch {
    throw new Error("Expo recommendation set is not valid JSON");
  }
  assert(Array.isArray(recommendations), "Expo recommendation set must be a JSON array");
  return recommendations;
}

function sha256(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function writeOutputs(values) {
  const outputPath = process.env.GITHUB_OUTPUT;
  assert(typeof outputPath === "string" && outputPath !== "", "GITHUB_OUTPUT is unavailable");
  appendFileSync(
    outputPath,
    `${Object.entries(values)
      .map(([key, value]) => `${key}=${String(value ?? "")}`)
      .join("\n")}\n`,
  );
}

function writeJsonOutput(name, value) {
  const outputPath = process.env.GITHUB_OUTPUT;
  assert(typeof outputPath === "string" && outputPath !== "", "GITHUB_OUTPUT is unavailable");
  const delimiter = `EXPO_DEPENDENCY_${randomUUID()}`;
  appendFileSync(outputPath, `${name}<<${delimiter}\n${JSON.stringify(value)}\n${delimiter}\n`);
}

function stdinText() {
  return readFileSync(0, "utf8");
}

function cli() {
  const command = process.argv[2];
  switch (command) {
    case "discover": {
      const repository = process.env.MAINTENANCE_REPOSITORY;
      const { candidate, ignoredForks } = selectMaintenancePullRequest(
        JSON.parse(stdinText()),
        repository,
      );
      const mainSha = process.env.MAIN_SHA;
      assert(typeof mainSha === "string" && COMMIT_SHA.test(mainSha), "Main SHA is invalid");
      writeOutputs({
        target_kind: candidate ? "existing" : "main",
        target_sha: candidate?.headRefOid ?? mainSha,
        target_pr_number: candidate?.number ?? "",
        target_branch: candidate?.headRefName ?? "",
        target_main_sha: mainSha,
        ignored_fork_count: ignoredForks.length,
      });
      if (ignoredForks.length > 0) {
        console.log(`Ignored ${ignoredForks.length} external fork maintenance PR candidate(s).`);
      }
      if (candidate) console.log(`Selected canonical Expo maintenance PR #${candidate.number}.`);
      else console.log("No canonical same-repository Expo maintenance PR is open.");
      return;
    }
    case "parse-check": {
      const exitCode = Number(process.env.EXPO_CHECK_EXIT_CODE);
      const result = parseExpoInstallCheck({
        exitCode,
        stdout: readFileSync(process.env.EXPO_CHECK_STDOUT_PATH, "utf8"),
        stderr: readFileSync(process.env.EXPO_CHECK_STDERR_PATH, "utf8"),
      });
      if (process.env.EXPECTED_CHECK_STATE && process.env.EXPECTED_CHECK_STATE !== result.state) {
        throw new Error(
          `Expo install check expected ${process.env.EXPECTED_CHECK_STATE} but returned ${result.state}`,
        );
      }
      writeOutputs({ check_state: result.state, needs_fix: result.needsFix });
      writeJsonOutput("recommendations", result.recommendations);
      console.log(`Expo compatibility result: ${result.state}.`);
      return;
    }
    case "decide": {
      const action = decideMaintenanceAction(process.env.TARGET_KIND, process.env.CHECK_STATE);
      writeOutputs({ action });
      console.log(`Maintenance action: ${action}.`);
      return;
    }
    case "capture-versions": {
      const packageJson = readPackageJson(process.env.PACKAGE_JSON_PATH);
      const versions = readExpoMajorMinor(packageJson);
      writeOutputs({
        expo_major_minor: versions.expo,
        react_native_major_minor: versions.reactNative,
      });
      return;
    }
    case "guard-versions": {
      const packageJson = readPackageJson(process.env.PACKAGE_JSON_PATH);
      const versions = readExpoMajorMinor(packageJson);
      assert(
        versions.expo === process.env.EXPECTED_EXPO_MAJOR_MINOR,
        `Expo major.minor changed from ${process.env.EXPECTED_EXPO_MAJOR_MINOR} to ${versions.expo}`,
      );
      assert(
        versions.reactNative === process.env.EXPECTED_REACT_NATIVE_MAJOR_MINOR,
        `React Native major.minor changed from ${process.env.EXPECTED_REACT_NATIVE_MAJOR_MINOR} to ${versions.reactNative}`,
      );
      console.log("Expo and React Native major.minor versions are unchanged.");
      return;
    }
    case "sync-overrides": {
      const packagePath = process.env.PACKAGE_JSON_PATH;
      const packageJson = readPackageJson(packagePath);
      const overrides = packageJson.pnpm?.overrides;
      if (overrides && Object.hasOwn(overrides, "expo-constants")) {
        const directVersion = packageJson.dependencies?.["expo-constants"];
        assert(
          typeof directVersion === "string" && directVersion.trim() !== "",
          "dependencies.expo-constants must exist when its pnpm override is configured",
        );
        overrides["expo-constants"] = directVersion;
      }
      const selector = syncFingerprintOverrideSelector(
        packageJson,
        readLockfile(process.env.LOCKFILE_PATH),
      );
      writeFileSync(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`);
      console.log(`Synchronized Expo dependency overrides (${selector.selector}).`);
      return;
    }
    case "verify-overrides": {
      verifyDependencyOverrides(
        readPackageJson(process.env.PACKAGE_JSON_PATH),
        readLockfile(process.env.LOCKFILE_PATH),
      );
      console.log("package.json and pnpm-lock.yaml overrides are synchronized.");
      return;
    }
    case "validate-prepared": {
      const baselinePackage = readPackageJson(process.env.BASELINE_PACKAGE_JSON_PATH);
      const packageJson = readPackageJson(process.env.PACKAGE_JSON_PATH);
      const lockfile = readLockfile(process.env.LOCKFILE_PATH);
      const recommendations = readRecommendationsJson(process.env.RECOMMENDATIONS_JSON);
      assertMajorMinorUnchanged(baselinePackage, packageJson);
      assertPackageChangeScope(baselinePackage, packageJson);
      assertRecommendedDependencyChanges(baselinePackage, packageJson, recommendations);
      verifyDependencyOverrides(packageJson, lockfile);
      console.log(
        "Prepared dependency files passed recommendation, version, package-scope, and lockfile checks.",
      );
      return;
    }
    case "validate-diff": {
      const files = stdinText().split("\0").filter(Boolean);
      const changedFiles = validateChangedFiles(files);
      writeOutputs({
        changed: changedFiles.length > 0,
        changed_files: changedFiles.join(","),
      });
      if (changedFiles.length === 0) console.log("No dependency changes remain after validation.");
      else console.log(`Validated changed files: ${changedFiles.join(", ")}.`);
      return;
    }
    case "assert-pr": {
      const expected = {
        number: Number(process.env.EXPECTED_PR_NUMBER),
        branch: process.env.EXPECTED_PR_BRANCH,
        headSha: process.env.EXPECTED_PR_HEAD_SHA,
      };
      assertExpectedPullRequest(
        JSON.parse(stdinText()),
        expected,
        process.env.MAINTENANCE_REPOSITORY,
      );
      console.log("The target Expo maintenance PR is still open at the expected HEAD.");
      return;
    }
    case "assert-selected-pr": {
      const expected = {
        number: Number(process.env.EXPECTED_PR_NUMBER),
        branch: process.env.EXPECTED_PR_BRANCH,
        headSha: process.env.EXPECTED_PR_HEAD_SHA,
      };
      assertSelectedMaintenancePullRequest(
        JSON.parse(stdinText()),
        expected,
        process.env.MAINTENANCE_REPOSITORY,
      );
      console.log("The unique canonical Expo maintenance PR is still open at the expected HEAD.");
      return;
    }
    case "assert-no-pr": {
      const { candidate } = selectMaintenancePullRequest(
        JSON.parse(stdinText()),
        process.env.MAINTENANCE_REPOSITORY,
      );
      assert(
        candidate === null,
        `Expo maintenance PR #${candidate?.number} appeared during preparation`,
      );
      assert(
        process.env.CURRENT_MAIN_SHA === process.env.EXPECTED_MAIN_SHA,
        "main changed during dependency preparation",
      );
      console.log("No canonical maintenance PR appeared and main is unchanged.");
      return;
    }
    case "validate-artifact": {
      const targetPackage = readPackageJson(process.env.TARGET_PACKAGE_JSON_PATH);
      const artifactPackage = readPackageJson(process.env.ARTIFACT_PACKAGE_JSON_PATH);
      const recommendations = readRecommendationsJson(process.env.RECOMMENDATIONS_JSON);
      assertMajorMinorUnchanged(targetPackage, artifactPackage);
      assertPackageChangeScope(targetPackage, artifactPackage);
      assertRecommendedDependencyChanges(targetPackage, artifactPackage, recommendations);
      assert(
        sha256(process.env.ARTIFACT_PACKAGE_JSON_PATH) === process.env.EXPECTED_PACKAGE_SHA256,
        "Dependency artifact package.json digest changed after validation",
      );
      assert(
        sha256(process.env.ARTIFACT_LOCKFILE_PATH) === process.env.EXPECTED_LOCKFILE_SHA256,
        "Dependency artifact lockfile digest changed after validation",
      );
      validateChangedFiles((process.env.ARTIFACT_CHANGED_FILES ?? "").split(","));
      console.log(
        "Dependency artifact passed package, lockfile digest, version, and allowlist checks.",
      );
      return;
    }
    case "validate-publish-diff": {
      const files = stdinText().split("\0").filter(Boolean);
      const changedFiles = validateChangedFiles(files);
      assert(
        changedFiles.length > 0,
        "Dependency artifact produced no changes against the target HEAD",
      );
      writeOutputs({ changed_files: changedFiles.join(",") });
      return;
    }
    default:
      throw new Error(`Unknown Expo dependency maintenance command: ${String(command)}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    cli();
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Expo dependency maintenance validation failed";
    console.error(`Expo dependency maintenance stopped: ${message}`);
    process.exitCode = 1;
  }
}
