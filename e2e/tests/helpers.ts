import { expect, type Page } from '@playwright/test';

export const isRealMode = process.env.E2E_MODE === 'real';

/** Short per-run suffix so repeated runs on a persistent real stack do not collide. */
export function makeRunSuffix(): string {
  return process.env.E2E_RUN_ID ?? String(Date.now()).slice(-5);
}

/** Log in as a simulated party via the /demo role picker. */
export async function loginAs(page: Page, partyId: string, expectedPath: string) {
  await page.goto('/demo');
  await expect(page.getByTestId('backend-health')).toBeVisible();
  await page.getByTestId(`role-${partyId}`).click();
  await page.waitForURL(`**${expectedPath}`);
}

/** Create EDB-SIM and SLSI-SIM issuers if they do not already exist. */
export async function ensureDemoIssuers(page: Page) {
  await page.goto('/demo');
  await expect(page.getByTestId('backend-health')).toBeVisible();
  await page.getByTestId('setup-issuers-btn').click();
  await expect(page.getByTestId('setup-issuers-status')).toContainText(/Created|already exist/i);
}

/** Register a grower on /issuer/gi and verify they appear active in the table. */
export async function registerProducer(
  page: Page,
  opts: { producerCode: string; districtId?: number; landAcres?: number; capacityKg?: number; phone: string },
) {
  await loginAs(page, 'GI-SIM', '/issuer/gi');
  const select = page.getByTestId('producer-district-select');
  await expect(select.locator('option').first()).toBeAttached();

  await page.getByTestId('producer-code-input').fill(opts.producerCode);
  await select.selectOption(String(opts.districtId ?? 0));
  await page.getByTestId('producer-land-input').fill(String(opts.landAcres ?? 2));
  await page.getByTestId('producer-capacity-input').fill(String(opts.capacityKg ?? 400));
  await page.getByTestId('producer-phone-input').fill(opts.phone);
  await page.getByTestId('register-producer-submit').click();

  await expect(page.getByTestId('register-producer-status')).toContainText(`Registered ${opts.producerCode}`);
  await expect(page.getByTestId('grower-qr-card')).toBeVisible();
  await expect(page.getByTestId(`producer-row-${opts.producerCode}`)).toContainText('active');
}

/** Propose a delivery as the collector and return its delivery code (e.g. DEL-0001). */
export async function proposeDelivery(page: Page, producerCode: string, weightKg: number): Promise<string> {
  await loginAs(page, 'COL-SOUTH-01', '/collector');
  await page.getByTestId('delivery-producer-input').fill(producerCode);
  await page.getByTestId('delivery-kg-input').fill(String(weightKg));
  await page.getByTestId('delivery-submit').click();

  const status = page.getByTestId('delivery-status');
  await expect(status).toBeVisible();
  const text = (await status.textContent()) ?? '';
  const match = text.trim().match(/([A-Za-z0-9-]+)\s+sent\./);
  if (!match?.[1]) {
    throw new Error(`Could not parse delivery code from status text: "${text}"`);
  }
  return match[1];
}
