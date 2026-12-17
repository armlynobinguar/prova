import { expect, type Page } from '@playwright/test';

const onPhone = async (page: Page) => page.locator('#areas').isVisible();

/** Shows one of the three parts. Side by side on a desktop, where there is nothing to do. */
export async function area(page: Page, name: 'Browse' | 'Request' | 'Response'): Promise<void> {
  if (!(await onPhone(page))) return;
  const tab = page.locator('#areas').getByRole('tab').nth(['Browse', 'Request', 'Response'].indexOf(name));
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

/** Shows one of the lists on the left. */
export async function browse(
  page: Page,
  list: 'Requests' | 'Scenarios' | 'History' | 'Variables',
): Promise<void> {
  await area(page, 'Browse');
  await page.locator('#side-tabs').getByRole('tab', { name: list }).click();
}

/** Opens one of the collection's requests. */
export async function open(page: Page, title: string): Promise<void> {
  await browse(page, 'Requests');
  await page.getByRole('treeitem', { name: title }).click();
  await expect(page.locator('#editor h1')).toHaveText(title);
}

/** Sends the request on show and goes to its answer. */
export async function send(page: Page): Promise<void> {
  await area(page, 'Request');
  await page.locator('#editor').getByRole('button', { name: 'Send', exact: true }).click();
}

/** Sends whatever the request on show still needs. */
export async function fillIn(page: Page): Promise<void> {
  await page.getByRole('button', { name: /Send (that one first|the \d+ requests)/ }).click();
  await expect(page.locator('.needs')).toBeHidden({ timeout: 20_000 });
}
