import fs from "node:fs";
import path from "node:path";
import axeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const repositoryRoot = process.cwd();
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?.trim();
if (executablePath) test.use({ launchOptions: { executablePath } });

async function chooseCorrectAnswers(
  page: import("@playwright/test").Page,
  quiz: { questions: { correct_value: string }[] },
): Promise<void> {
  for (let index = 0; index < quiz.questions.length; index += 1) {
    const question = quiz.questions[index];
    if (question === undefined) throw new Error(`問題 ${index + 1} がありません`);
    await page.locator('input[type="radio"]').nth("ABCD".indexOf(question.correct_value)).check();
    if (index + 1 < quiz.questions.length) await page.getByRole("button", { name: "次へ" }).click();
  }
}

async function completeQuiz(
  page: import("@playwright/test").Page,
  moduleId: string,
): Promise<void> {
  await page.goto(`/docs/curriculum/ai-assisted-qa/quizzes/${moduleId}.html`);
  await page.getByRole("button", { name: "回答を始める" }).click();
  await chooseCorrectAnswers(page, readQuiz(moduleId));
  await page.getByRole("button", { name: "結果を確認" }).click();
}

function readQuiz(moduleId: string): { questions: { correct_value: string }[] } {
  return JSON.parse(
    fs.readFileSync(
      path.join(repositoryRoot, `docs/curriculum/ai-assisted-qa/quizzes/${moduleId}.json`),
      "utf8",
    ),
  ) as { questions: { correct_value: string }[] };
}

async function expectCoursePageAccessible(page: import("@playwright/test").Page): Promise<void> {
  const accessibility = await new axeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(
    accessibility.violations.map((violation) => ({
      id: violation.id,
      targets: violation.nodes.map((node) => node.target),
    })),
  ).toEqual([]);
}

const moduleIds = Array.from({ length: 11 }, (_, index) => `M${String(index).padStart(2, "0")}`);

test.describe("AI協働QAの公開クイズ画面", () => {
  for (const moduleId of moduleIds) {
    test(`${moduleId}の全問題を完了し、採点・復習を表示する`, async ({ page }) => {
      const quiz = readQuiz(moduleId);
      await page.goto(`/docs/curriculum/ai-assisted-qa/quizzes/${moduleId}.html`);
      await expect(page.getByRole("heading", { name: `${moduleId}の確認クイズ` })).toBeVisible();
      await expect(page.locator(".primary-navigation a[aria-current='page']")).toHaveCount(0);
      await expect(page.locator(".module-sections a[aria-current='page']")).toHaveText("クイズ");
      await expect(page.locator(".module-progress")).toContainText(moduleId);
      await expect(page.locator(".module-pager")).toBeVisible();
      expect(await page.locator("body").innerText()).not.toContain("SHA-256:");
      expect(await page.locator("body").innerText()).not.toMatch(/[a-f0-9]{64}/i);
      await page.getByRole("button", { name: "回答を始める" }).click();
      await expect(page.getByText(`第1問 / 全${quiz.questions.length}問`)).toBeVisible();
      await expectCoursePageAccessible(page);
      await chooseCorrectAnswers(page, quiz);
      await page.getByRole("button", { name: "結果を確認" }).click();
      await expect(
        page.getByText(`${quiz.questions.length} / ${quiz.questions.length}問正解（100%）`),
      ).toBeVisible();
      await expect(page.locator(".result-question")).toHaveCount(quiz.questions.length);
      await expect(page.getByRole("link", { name: "教材の復習先" }).first()).toBeVisible();
    });
  }

  for (const moduleId of moduleIds) {
    test(
      moduleId +
        " 全教材・全クイズをdesktop/tablet/mobileで表示し、導線・アクセシビリティ・横幅を確認する",
      async ({ page }) => {
        await page.setViewportSize({ width: 1365, height: 900 });
        await page.goto(`/docs/curriculum/ai-assisted-qa/modules/${moduleId}/`);
        await expect(page.locator(".module-progress")).toContainText(moduleId);
        await expect(page.locator(".primary-navigation a[aria-current='page']")).toContainText(
          moduleId,
        );
        await expect(
          page.locator(".course-resources a[href*='/resources/training/']").first(),
        ).toBeVisible();
        await expect(page.locator(".module-pager")).toBeVisible();
        const images = page.locator(".document-body img");
        const imageCounts: Record<string, number> = { M00: 3, M01: 3, M03: 4, M05: 4, M09: 3 };
        const expectedImages = imageCounts[moduleId] ?? 2;
        await expect(images).toHaveCount(expectedImages);
        for (let imageIndex = 0; imageIndex < expectedImages; imageIndex += 1) {
          const image = images.nth(imageIndex);
          // Browser-native lazy loading starts only when an image approaches the viewport.
          await image.scrollIntoViewIfNeeded();
          await expect
            .poll(() => image.evaluate((node) => (node as HTMLImageElement).complete))
            .toBe(true);
          await expect
            .poll(() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth))
            .toBeGreaterThan(0);
        }
        await expectCoursePageAccessible(page);
        const visibleText = await page.locator("body").innerText();
        expect(visibleText).not.toContain("SHA-256:");
        expect(visibleText).not.toMatch(/(?:source_sha|spec_sha256)\s*[:=]\s*[a-f0-9]{40,64}\b/i);
        expect(visibleText).not.toMatch(/[a-f0-9]{64}/i);

        await page.setViewportSize({ width: 768, height: 1024 });
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        ).toBe(true);
        await expectCoursePageAccessible(page);

        await page.setViewportSize({ width: 375, height: 812 });
        await expect(page.locator(".mobile-primary-navigation")).toBeVisible();
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        ).toBe(true);
        await expectCoursePageAccessible(page);

        const quiz = readQuiz(moduleId);
        await page.setViewportSize({ width: 768, height: 1024 });
        await page.goto(`/docs/curriculum/ai-assisted-qa/quizzes/${moduleId}.html`);
        await expect(page.locator(".module-progress")).toContainText(moduleId);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        ).toBe(true);
        await expectCoursePageAccessible(page);

        await page.setViewportSize({ width: 375, height: 812 });
        await page.getByRole("button", { name: "回答を始める" }).click();
        await expect(page.getByText(`第1問 / 全${quiz.questions.length}問`)).toBeVisible();
        await expectCoursePageAccessible(page);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        ).toBe(true);
        const quizVisibleText = await page.locator("body").innerText();
        expect(quizVisibleText).not.toContain("SHA-256:");
        expect(quizVisibleText).not.toMatch(
          /(?:source_sha|spec_sha256)\s*[:=]\s*[a-f0-9]{40,64}\b/i,
        );
        await chooseCorrectAnswers(page, quiz);
        await page.getByRole("button", { name: "結果を確認" }).click();
        await expect(page.locator(".result-question")).toHaveCount(quiz.questions.length);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        ).toBe(true);
        await expectCoursePageAccessible(page);
      },
    );
  }

  test("学習マップの本人確認が同一ブラウザに保存され、正式評価と分離される", async ({ page }) => {
    await page.goto("/docs/curriculum/ai-assisted-qa/objectives.html");
    const objective = page.locator('[data-objective-id="M05-01"]');
    await objective.locator("summary").click();
    const node = page.locator('[data-knowledge-node="K-M05-11"]');
    const button = node.getByRole("button", { name: "本人確認：未確認" });
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await button.click();
    await expect(node.getByRole("button")).toHaveAttribute("aria-pressed", "true");
    await expect(node).toContainText("正式評価ではありません");

    await page.reload();
    await page.locator('[data-objective-id="M05-01"] summary').click();
    const restored = page.locator('[data-knowledge-node="K-M05-11"]');
    await expect(restored.getByRole("button")).toHaveAttribute("aria-pressed", "true");
    await expect(restored).toContainText("本人確認済み");
  });

  test("同じ理解ノードの本人確認をすべての学習項目に反映する", async ({ page }) => {
    await page.goto("/docs/curriculum/ai-assisted-qa/objectives.html");
    for (const id of ["M00-01", "M00-04"]) {
      await page.locator(`[data-objective-id="${id}"] summary`).click();
    }
    const buttons = page.locator('[data-knowledge-id="K-M00-01"]');
    await expect(buttons).toHaveCount(2);
    await buttons.first().click();
    await expect(buttons.last()).toHaveAttribute("aria-pressed", "true");
    await expect(buttons.last()).toContainText("本人確認済み");
    await buttons.last().click();
    await expect(buttons.first()).toHaveAttribute("aria-pressed", "false");
    await expect(buttons.first()).toContainText("未確認");
  });

  test("学習マップの演習手順から各モジュールのWeb演習へ移動する", async ({ page }) => {
    for (const moduleId of moduleIds) {
      await page.goto("/docs/curriculum/ai-assisted-qa/objectives.html");
      const section = page.locator(`section#${moduleId}`);
      await section.locator("summary").first().click();
      const link = section.getByRole("link", { name: "演習手順" }).first();
      const target = `/docs/curriculum/ai-assisted-qa/modules/${moduleId}/exercise.html`;
      await expect(link).toHaveAttribute("href", target);
      await link.click();
      await expect(page).toHaveURL(target);
      await expect(page.locator(".module-sections [aria-current='page']")).toHaveText("演習");
    }
  });

  test("M00/M01/M03/M05の教材とクイズをdesktop/mobileで撮影する", async ({ page }) => {
    const screenshotDirectory = path.join(repositoryRoot, "output", "playwright", "ai-assisted-qa");
    fs.mkdirSync(screenshotDirectory, { recursive: true });

    for (const moduleId of ["M00", "M01", "M03", "M05"]) {
      await page.setViewportSize({ width: 1365, height: 900 });
      await page.goto(`/docs/curriculum/ai-assisted-qa/modules/${moduleId}/`);
      await page.screenshot({
        path: path.join(screenshotDirectory, `${moduleId}-lesson-desktop.png`),
        fullPage: false,
      });
      await page.setViewportSize({ width: 375, height: 812 });
      await page.screenshot({
        path: path.join(screenshotDirectory, `${moduleId}-lesson-mobile.png`),
        fullPage: false,
      });

      await page.setViewportSize({ width: 1365, height: 900 });
      await page.goto(`/docs/curriculum/ai-assisted-qa/quizzes/${moduleId}.html`);
      await page.screenshot({
        path: path.join(screenshotDirectory, `${moduleId}-quiz-start-desktop.png`),
        fullPage: false,
      });
      await page.getByRole("button", { name: "回答を始める" }).click();
      await page.screenshot({
        path: path.join(screenshotDirectory, `${moduleId}-quiz-question-desktop.png`),
        fullPage: false,
      });
      const quiz = readQuiz(moduleId);
      await chooseCorrectAnswers(page, quiz);
      await expect(page.getByRole("button", { name: "結果を確認" })).toBeEnabled();
      await page.getByRole("button", { name: "結果を確認" }).click();
      await expect(page.locator(".result-question")).toHaveCount(quiz.questions.length);
      await page.screenshot({
        path: path.join(screenshotDirectory, `${moduleId}-quiz-result-desktop.png`),
        fullPage: false,
      });

      await page.evaluate((id) => localStorage.removeItem(`ai-assisted-qa-quiz:${id}`), moduleId);
      await page.setViewportSize({ width: 375, height: 812 });
      await page.reload();
      await expect(page.getByRole("button", { name: "回答を始める" })).toBeVisible();
      await page.screenshot({
        path: path.join(screenshotDirectory, `${moduleId}-quiz-start-mobile.png`),
        fullPage: false,
      });
      await page.getByRole("button", { name: "回答を始める" }).click();
      await page.screenshot({
        path: path.join(screenshotDirectory, `${moduleId}-quiz-question-mobile.png`),
        fullPage: false,
      });
      await chooseCorrectAnswers(page, quiz);
      await expect(page.getByRole("button", { name: "結果を確認" })).toBeEnabled();
      await page.getByRole("button", { name: "結果を確認" }).click();
      await expect(page.locator(".result-question")).toHaveCount(quiz.questions.length);
      await page.screenshot({
        path: path.join(screenshotDirectory, `${moduleId}-quiz-result-mobile.png`),
        fullPage: false,
      });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
    }
  });

  test("一問ずつ回答し、全問終了後に結果・解説・復習先を表示して再開できる", async ({ page }) => {
    const quiz = readQuiz("M02");
    await page.goto("/docs/curriculum/ai-assisted-qa/quizzes/M02.html");
    await page.getByRole("button", { name: "回答を始める" }).click();

    await expect(page.getByText(`第1問 / 全${quiz.questions.length}問`)).toBeVisible();
    await expect(page.getByText("この条件での理由:")).toHaveCount(0);
    await chooseCorrectAnswers(page, quiz);
    await expect(page.getByRole("button", { name: "結果を確認" })).toBeEnabled();
    await page.getByRole("button", { name: "結果を確認" }).click();
    await expect(
      page.getByText(`${quiz.questions.length} / ${quiz.questions.length}問正解（100%）`),
    ).toBeVisible();
    await expect(page.getByText("この条件での理由:").first()).toBeVisible();
    await expect(page.getByRole("link", { name: "教材の復習先" }).first()).toHaveAttribute(
      "href",
      "/docs/curriculum/ai-assisted-qa/modules/M02/#例カート数量の上限",
    );

    await page.reload();
    await expect(
      page.getByText(`${quiz.questions.length} / ${quiz.questions.length}問正解（100%）`),
    ).toBeVisible();
    await page.getByRole("button", { name: "このクイズを最初からやり直す" }).click();
    await expect(page.getByRole("button", { name: "回答を始める" })).toBeVisible();
    await page.getByRole("button", { name: "回答を始める" }).click();
    await expect(page.getByText(`第1問 / 全${quiz.questions.length}問`)).toBeVisible();
    await expect(page.locator('input[type="radio"]:checked')).toHaveCount(0);
  });

  test("再挑戦で対象モジュールの回答と学習マップの得点だけをリセットする", async ({ page }) => {
    await completeQuiz(page, "M00");
    const map = "/docs/curriculum/ai-assisted-qa/objectives.html";
    const score = page.locator("#M00 [data-knowledge-quiz]").filter({ hasText: "問正解" });
    await page.goto(map);
    expect(await score.count()).toBeGreaterThan(0);
    await page.goto("/docs/curriculum/ai-assisted-qa/quizzes/M00.html");
    await page.getByRole("button", { name: "このクイズを最初からやり直す" }).click();
    expect(await page.evaluate(() => localStorage.getItem("ai-assisted-qa-quiz:M00"))).toBeNull();
    expect(
      await page.evaluate(() => localStorage.getItem("ai-assisted-qa-quiz-history:M00")),
    ).not.toBeNull();
    await page.goto(map);
    await expect(score).toHaveCount(0);
  });

  test("学習マップだけ保存できない場合も再挑戦の回答は再開できる", async ({ page }) => {
    await page.addInitScript(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === "ai-assisted-qa-knowledge-quiz:M05") {
          throw new DOMException("Storage quota exceeded", "QuotaExceededError");
        }
        return original.call(this, key, value);
      };
    });
    await completeQuiz(page, "M05");
    await page.getByRole("button", { name: "このクイズを最初からやり直す" }).click();
    await page.getByRole("button", { name: "回答を始める" }).click();
    await page.getByRole("radio").first().check();
    await page.reload();
    const resume = page.getByRole("button", { name: "続きから再開（第1問）" });
    await expect(resume).toBeVisible();
    await resume.click();
    await expect(page.getByRole("radio").first()).toBeChecked();
  });

  test("学習マップの得点が壊れていても途中からやり直した回答を再開できる", async ({ page }) => {
    await page.goto("/docs/curriculum/ai-assisted-qa/quizzes/M05.html");
    await page.getByRole("button", { name: "回答を始める" }).click();
    await page.getByRole("radio").first().check();
    await page.getByRole("button", { name: "次へ" }).click();
    await page.evaluate(() => localStorage.setItem("ai-assisted-qa-knowledge-quiz:M05", "{"));
    await page.reload();
    await page.getByRole("button", { name: "最初からやり直す", exact: true }).click();
    await page.getByRole("radio").nth(1).check();
    await page.reload();
    await page.getByRole("button", { name: "続きから再開（第1問）" }).click();
    await expect(page.getByRole("radio").nth(1)).toBeChecked();
  });

  test("再挑戦の直前に別版で保存された回答を上書きしない", async ({ page }) => {
    await completeQuiz(page, "M05");
    const other = JSON.stringify({
      revision: "another-version",
      answers: { "M05-Q01": "C" },
      currentIndex: 1,
      resultStatus: "in_progress",
    });
    await page.evaluate((value) => localStorage.setItem("ai-assisted-qa-quiz:M05", value), other);
    await page.getByRole("button", { name: "このクイズを最初からやり直す" }).click();
    await page.getByRole("button", { name: "回答を始める" }).click();
    await page.getByRole("radio").first().check();
    expect(await page.evaluate(() => localStorage.getItem("ai-assisted-qa-quiz:M05"))).toBe(other);
  });

  test("クイズデータの読込中は開始できず、検証後の最初の操作で開始する", async ({ page }) => {
    const start = page.getByRole("button", { name: "回答を始める" });
    let disabledDuringLoad = false;
    await page.route("**/M03.json", async (route) => {
      disabledDuringLoad = await start.isDisabled();
      await route.continue();
    });
    await page.goto("/docs/curriculum/ai-assisted-qa/quizzes/M03.html");
    await start.click();
    await expect(page.getByRole("radio").first()).toBeVisible();
    expect(disabledDuringLoad).toBe(true);
  });

  test("未回答の問題を飛ばせない", async ({ page }) => {
    const quiz = readQuiz("M03");
    await page.goto("/docs/curriculum/ai-assisted-qa/quizzes/M03.html");
    await page.getByRole("button", { name: "回答を始める" }).click();
    await page.getByRole("button", { name: "次へ" }).click();
    const error = page.getByRole("alert").filter({ hasText: "回答を1つ選んでから進んでください" });
    await expect(error).toBeVisible();
    await expect(page.getByText(`第1問 / 全${quiz.questions.length}問`)).toBeVisible();
    await page.getByRole("radio").first().check();
    await page.getByRole("button", { name: "次へ" }).click();
    await page.getByRole("button", { name: "次へ" }).click();
    await expect(error).toBeVisible();
    await page.getByRole("button", { name: "前へ" }).click();
    await expect(page.getByRole("radio").first()).toBeChecked();
    await expect(error).toBeHidden();
  });

  test("クイズのJSON版が変わると保存回答を引き継がない", async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        "ai-assisted-qa-quiz:M05",
        JSON.stringify({
          revision: "sha256:outdated",
          answers: { "M05-Q01": "A" },
          currentIndex: 1,
          resultStatus: "in_progress",
        }),
      );
    });
    await page.goto("/docs/curriculum/ai-assisted-qa/quizzes/M05.html");
    await expect(
      page.getByText(
        "クイズの版が更新されました。旧版の履歴は同じブラウザ内に保存し、新しい版で確認してください。",
      ),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "回答を始める" })).toBeVisible();
  });

  test("旧版の回答を退避してからのみ、新版の保存を始める", async ({ page }) => {
    await page.goto("/docs/curriculum/ai-assisted-qa/objectives.html");
    const oldAnswer = JSON.stringify({
      revision: "outdated-version",
      answers: { "M05-Q01": "A" },
      currentIndex: 1,
      resultStatus: "in_progress",
    });
    await page.evaluate(
      (value) => localStorage.setItem("ai-assisted-qa-quiz:M05", value),
      oldAnswer,
    );
    await page.goto("/docs/curriculum/ai-assisted-qa/quizzes/M05.html");
    await expect(
      page.getByRole("status").filter({ hasText: "旧版の履歴は同じブラウザ内に保存" }),
    ).toBeVisible();
    const saved = await page.evaluate(() => ({
      current: localStorage.getItem("ai-assisted-qa-quiz:M05"),
      history: localStorage.getItem("ai-assisted-qa-quiz-history:M05"),
    }));
    expect(saved.current).toBeNull();
    expect(JSON.parse(saved.history ?? "[]")).toEqual([JSON.parse(oldAnswer)]);
    await page.getByRole("button", { name: "回答を始める" }).click();
    await page.locator('input[type="radio"]').first().check();
    const current = await page.evaluate(() => localStorage.getItem("ai-assisted-qa-quiz:M05"));
    expect(JSON.parse(current ?? "{}").revision).not.toBe("outdated-version");
  });

  test("旧回答の退避に失敗すると旧回答を維持し、新版で上書きしない", async ({ page }) => {
    await page.goto("/docs/curriculum/ai-assisted-qa/objectives.html");
    const oldAnswer = JSON.stringify({
      revision: "outdated-version",
      answers: { "M05-Q01": "C" },
      currentIndex: 1,
      resultStatus: "in_progress",
    });
    await page.evaluate(
      (value) => localStorage.setItem("ai-assisted-qa-quiz:M05", value),
      oldAnswer,
    );
    await page.addInitScript(() => {
      const originalSetItem = Storage.prototype.setItem;
      let failArchive = true;
      Storage.prototype.setItem = function (key, value) {
        if (failArchive && key === "ai-assisted-qa-quiz-history:M05") {
          failArchive = false;
          throw new DOMException("Storage quota exceeded", "QuotaExceededError");
        }
        return originalSetItem.call(this, key, value);
      };
    });
    await page.goto("/docs/curriculum/ai-assisted-qa/quizzes/M05.html");
    await expect(
      page.getByRole("status").filter({ hasText: "旧版の回答を退避できないため" }),
    ).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("ai-assisted-qa-quiz:M05"))).toBe(
      oldAnswer,
    );
    await page.getByRole("button", { name: "回答を始める" }).click();
    await page.locator('input[type="radio"]').first().check();
    expect(await page.evaluate(() => localStorage.getItem("ai-assisted-qa-quiz:M05"))).toBe(
      oldAnswer,
    );
    await chooseCorrectAnswers(page, readQuiz("M05"));
    await page.getByRole("button", { name: "結果を確認" }).click();
    await page.getByRole("button", { name: "このクイズを最初からやり直す" }).click();
    await page.getByRole("button", { name: "回答を始める" }).click();
    await expect(page.getByRole("radio").first()).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("ai-assisted-qa-quiz:M05"))).toBe(
      oldAnswer,
    );
    expect(
      await page.evaluate(() => localStorage.getItem("ai-assisted-qa-quiz-history:M05")),
    ).toBeNull();
  });

  test("HTMLとJSONの配布版が混在すると保存回答を維持して拒否する", async ({ page }) => {
    await page.goto("/docs/curriculum/ai-assisted-qa/quizzes/M05.html");
    await page.evaluate(() => {
      localStorage.setItem(
        "ai-assisted-qa-quiz:M05",
        JSON.stringify({
          revision: document.body.dataset.revision,
          answers: { "M05-Q01": "B" },
          currentIndex: 1,
          resultStatus: "in_progress",
        }),
      );
    });
    const storedAnswer = await page.evaluate(() => localStorage.getItem("ai-assisted-qa-quiz:M05"));
    await page.route("**/M05.json", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...readQuiz("M05"), revised_content: true }),
      });
    });
    await page.reload();
    await expect(page.getByRole("alert")).toContainText(
      "教材とクイズデータの版が一致しません。ページを再読み込みしてください。",
    );
    await expect(page.locator("#start-panel")).toBeHidden();
    await expect(page.locator("#question-panel")).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem("ai-assisted-qa-quiz:M05"))).toBe(
      storedAnswer,
    );
  });

  test("同じ版の途中回答だけをモジュール単位で保存し、続きから再開できる", async ({ page }) => {
    const quiz = readQuiz("M05");
    await page.goto("/docs/curriculum/ai-assisted-qa/quizzes/M05.html");
    await page.getByRole("button", { name: "回答を始める" }).click();
    await page.locator('input[type="radio"]').nth(1).check();
    await page.getByRole("button", { name: "次へ" }).click();

    const savedKeys = await page.evaluate(() => {
      const stored = localStorage.getItem("ai-assisted-qa-quiz:M05");
      if (stored === null) return [];
      return Object.keys(JSON.parse(stored)).sort();
    });
    expect(savedKeys).toEqual(["answers", "currentIndex", "resultStatus", "revision"]);

    await page.reload();
    await page.getByRole("button", { name: "続きから再開（第2問）" }).click();
    await expect(page.getByText(`第2問 / 全${quiz.questions.length}問`)).toBeVisible();
    await page.getByRole("button", { name: "前へ" }).click();
    await expect(page.locator('input[type="radio"]').nth(1)).toBeChecked();
  });

  test("375px幅でキーボード操作でき、横スクロールとWCAG 2.1 AA違反がない", async ({ page }) => {
    const quiz = readQuiz("M06");
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/docs/curriculum/ai-assisted-qa/quizzes/M06.html");
    await page.getByRole("button", { name: "回答を始める" }).click();
    await page.locator('input[type="radio"]').first().focus();
    await page.keyboard.press("Space");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");

    await expect(page.getByText(`第2問 / 全${quiz.questions.length}問`)).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    const accessibility = await new axeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(accessibility.violations.map((violation) => violation.id)).toEqual([]);
  });

  test("取得失敗を表示し、ページ再読み込み後にクイズを始められる", async ({ page }) => {
    let firstRequest = true;
    await page.route("**/M10.json", async (route) => {
      if (firstRequest) {
        firstRequest = false;
        await route.fulfill({ status: 503, contentType: "text/plain", body: "unavailable" });
      } else {
        await route.continue();
      }
    });
    await page.goto("/docs/curriculum/ai-assisted-qa/quizzes/M10.html");
    await expect(page.getByRole("alert")).toContainText(
      "クイズデータを読み込めませんでした。ページを再読み込みしてください。",
    );
    await expect(page.getByRole("button", { name: "回答を始める" })).toBeHidden();
    await page.reload();
    await expect(page.getByRole("alert")).toBeHidden();
    await page.getByRole("button", { name: "回答を始める" }).click();
    await expect(page.getByText(`第1問 / 全${readQuiz("M10").questions.length}問`)).toBeVisible();
  });

  test("0問・別モジュールID・選択肢欠落のクイズを拒否する", async ({ page }) => {
    const valid = JSON.parse(
      fs.readFileSync(
        path.join(repositoryRoot, "docs/curriculum/ai-assisted-qa/quizzes/M10.json"),
        "utf8",
      ),
    );
    const malformed = [
      { ...valid, questions: [] },
      { ...valid, questions: [{ ...valid.questions[0], id: "M09-Q01" }] },
      { ...valid, questions: [{ ...valid.questions[0], options: [] }] },
    ];
    for (const document of malformed) {
      await page.route("**/M10.json", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(document),
        });
      });
      await page.goto("/docs/curriculum/ai-assisted-qa/quizzes/M10.html");
      await expect(page.getByRole("alert")).toContainText("クイズデータの形式が正しくありません");
      await expect(page.getByRole("button", { name: "回答を始める" })).toBeHidden();
      await page.unroute("**/M10.json");
    }
  });

  test("形式が壊れたJSONを受け入れず、クイズ開始を拒否する", async ({ page }) => {
    await page.route("**/M10.json", async (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          schema_version: 1,
          module_id: "M10",
          questions: [{ id: "M10-Q01", question: "broken", options: [] }],
        }),
      }),
    );
    await page.goto("/docs/curriculum/ai-assisted-qa/quizzes/M10.html");
    await expect(page.getByRole("alert")).toContainText("クイズデータの形式が正しくありません");
    await expect(page.getByRole("button", { name: "回答を始める" })).toHaveCount(0);
  });
});
