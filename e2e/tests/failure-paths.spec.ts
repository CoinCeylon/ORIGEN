import { expect, test } from '@playwright/test';
import { loginAs, makeRunSuffix, proposeDelivery, registerProducer } from './helpers';

test.describe('Failure paths (rejected SMS, overweight batch, missing batch)', () => {
  test('grower rejecting SMS marks delivery rejected and blocks transfer', async ({ page }) => {
    const suffix = makeRunSuffix();
    const producerCode = `GL-R${suffix}`;
    const growerPhone = `+9477${suffix}22`;

    await registerProducer(page, {
      producerCode,
      districtId: 0,
      landAcres: 2,
      capacityKg: 400,
      phone: growerPhone,
    });

    const deliveryCode = await proposeDelivery(page, producerCode, 80);

    await page.goto(`/sms/${encodeURIComponent(growerPhone)}`);
    await expect(page.getByTestId('sms-messages')).toContainText('80');
    await page.getByTestId('sms-reply-reject').click();

    await loginAs(page, 'COL-SOUTH-01', '/collector');
    const row = page.getByTestId(`delivery-row-${deliveryCode}`);
    await expect(row).toContainText('rejected');
    await expect(page.getByTestId(`delivery-select-${deliveryCode}`)).toHaveCount(0);
  });

  test('overweight batch (>95% of inputs) is rejected with WEIGHT_IMBALANCE and releases delivery', async ({ page }) => {
    const suffix = makeRunSuffix();
    const producerCode = `GL-W${suffix}`;
    const growerPhone = `+9477${suffix}33`;
    const batchId = `CC-2026-W${suffix}`;

    await registerProducer(page, {
      producerCode,
      districtId: 0,
      landAcres: 2,
      capacityKg: 400,
      phone: growerPhone,
    });

    const deliveryCode = await proposeDelivery(page, producerCode, 100);

    await page.goto(`/sms/${encodeURIComponent(growerPhone)}`);
    await expect(page.getByTestId('sms-messages')).toContainText('100');
    await page.getByTestId('sms-reply-confirm').click();

    await loginAs(page, 'COL-SOUTH-01', '/collector');
    const row = page.getByTestId(`delivery-row-${deliveryCode}`);
    await expect(row).toContainText('recorded');
    await page.getByTestId(`delivery-select-${deliveryCode}`).check();
    await page.getByTestId('transfer-submit').click();
    await expect(row).toContainText('transferred');

    // 100 kg input -> max export weight after 5% loss is 95 kg; 96 kg must be rejected before proving.
    await loginAs(page, 'EXP-SIM-01', '/exporter');
    const deliveryCheckbox = page.getByTestId(`exporter-delivery-${deliveryCode}`);
    await deliveryCheckbox.check();
    await page.getByTestId('batch-id-input').fill(batchId);
    await page.getByTestId('batch-weight-input').fill('96');
    await page.getByTestId('batch-submit').click();

    await expect(page.getByTestId('batch-result')).toHaveAttribute('data-status', 'rejected');
    await expect(page.getByTestId('batch-rejected')).toContainText('WEIGHT_IMBALANCE');
    await expect(deliveryCheckbox).toBeVisible();
  });

  test('verifying a non-existent batch shows an error alert and never a satisfied badge', async ({ page }) => {
    await page.goto('/verify');
    await page.getByTestId('verify-batch-input').fill('CC-9999-MISSING');
    await page.getByTestId('verify-submit').click();
    await page.waitForURL('**/verify/CC-9999-MISSING');

    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByTestId('verify-overall')).toHaveCount(0);
  });
});
