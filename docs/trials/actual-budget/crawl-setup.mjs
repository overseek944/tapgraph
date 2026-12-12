// Every crawler session starts with the product's demo budget open (accounts, transactions, categories).
export async function setup({ page, baseUrl }) {
  await page.goto(baseUrl);
  await page.getByRole('button', { name: 'Try the demo' }).click({ timeout: 60000 });
  await page.waitForURL(/budget/, { timeout: 60000 });
  await page.waitForTimeout(5000);
  await page.getByRole('button', { name: 'Close' }).click({ timeout: 3000 }).catch(() => {});
}
