# 補助Chromeケースの再現

以下は証拠として保存するコードであり、既存E2Eや製品実装には組み込んでいない。

リポジトリrootの未追跡ディレクトリ `.artifacts/full-qa/` に次の2ファイルを置き、固定版をautomationビルドし専用loopbackサーバーを起動する。

## purchase-bva.spec.ts

```ts
import { test, expect } from "../../e2e/web/fixtures";

for (const row of [
  { id: "PUR-TC-08", scenario: "default", slug: "product-mug", size: null, upper: 5 },
  { id: "PUR-TC-09", scenario: "low-stock", slug: "product-basic-shirt", size: "M", upper: 3 },
] as const) {
  test(`${row.id} quantity at U-1, U and U+1`, async ({ page, scenario }) => {
    await scenario(row.scenario);
    async function add(quantity: number, expected: string) {
      await page.goto(`/products/${row.slug}`);
      if (row.size) await page.getByRole("button", { name: row.size, exact: true }).click();
      await page.getByLabel("数量").selectOption(String(quantity));
      await page.getByRole("button", { name: "カートに追加" }).click();
      await expect(page.getByRole("status")).toContainText(expected);
    }
    async function checkCart(quantity: number) {
      await page.goto("/cart");
      await expect(page.getByLabel("数量")).toHaveValue(String(quantity));
    }
    await add(row.upper - 1, "カートへ追加しました");
    await checkCart(row.upper - 1);
    await add(1, "カートへ追加しました");
    await checkCart(row.upper);
    await add(1, "追加できませんでした");
    await checkCart(row.upper);
  });
}
```

## playwright.config.ts

```ts
import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "../..", testIgnore: [/node_modules/], testMatch: /(?:phase1-required|purchase-bva)\.spec\.ts/,
  timeout: 90000, expect: {timeout: 7500},
  use: { baseURL: process.env.PLAYWRIGHT_BASE_URL, trace: "on" },
  projects: [{name:"chromium", use:{...devices["Desktop Chrome"], launchOptions:{
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
  }}}],
});
```

## 実行

```sh
corepack pnpm exec playwright test --config=.artifacts/full-qa/playwright.config.ts --project=chromium --grep '0[1-7] |PUR-TC-0[89]' --workers=1 --retries=0 --repeat-each=1 --reporter=list,json
```

実行時は `PLAYWRIGHT_BASE_URL` を専用loopback、`PLAYWRIGHT_CHROMIUM_EXECUTABLE` をローカルのChromium実行ファイルに指定する。実測時はテスト結果JSONとPlaywright APIの補助reporterを併用した。
