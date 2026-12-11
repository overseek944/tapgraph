// Example crawler hook (tapgraph crawl --setup examples/demo-app/crawl-setup.mjs):
// runs in every fresh crawler session, before the walk starts. Here it signs in through the UI.
export async function setup({ page, baseUrl }) {
  await page.goto(baseUrl + '#/signin');
  await page.getByLabel('Email').fill('crawler@example.com');
  await page.getByLabel('Password').fill('not-a-real-password');
  await page.locator('#signin').getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: 'Sign out' }).waitFor();
}
