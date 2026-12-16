import { expect, test } from "@playwright/test";

test("expected failure exercise: inspect the generated failure evidence", async ({ page }) => {
  // このTestはTrace／Screenshot／Videoを確認するための意図的なFailureです。
  // 受講者の自然なFailureやC09のdiagnostic initialとは別物として記録し、非0終了を期待結果として扱います。
  const response = await page.goto("/");
  expect(response?.ok(), "演習ページの取得に失敗しました").toBe(true);
  await expect(
    page.getByRole("heading", { name: "決定的なシナリオで、確かなテストを。" }),
  ).toBeVisible();
  expect(true, "[training:expected-failure] 演習用に意図的に失敗します").toBe(false);
});
