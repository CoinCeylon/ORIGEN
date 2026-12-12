import { expect, test } from '@playwright/test';
import { ensureDemoIssuers, loginAs, makeRunSuffix, proposeDelivery, registerProducer } from './helpers';

test.describe('Full cinnamon origin flow (register -> deliver -> certify -> batch -> verify -> revoke)', () => {
  test('completes happy path through UI and flips buyer verification to not_satisfied after revocation', async ({ page }) => {
    const suffix = makeRunSuffix();
    const producerCode = `GL-E${suffix}`;
    const growerPhone = `+9477${suffix}11`;
    const batchId = `CC-2026-E${suffix}`;

    // 0. Create demo issuers (idempotent if already present on real stack).
    await ensureDemoIssuers(page);

    // 1. Register producer (GI issuer).
    await registerProducer(page, {
      producerCode,
      districtId: 0,
      landAcres: 2,
      capacityKg: 400,
      phone: growerPhone,
    });

    // 2. Record delivery (Collector) + confirm via SMS + transfer to exporter.
    const deliveryCode = await proposeDelivery(page, producerCode, 150);

    await page.goto(`/sms/${encodeURIComponent(growerPhone)}`);
    await expect(page.getByTestId('sms-messages')).toContainText('150');
    await page.getByTestId('sms-reply-confirm').click();
    await expect(page.getByTestId('sms-messages')).toContainText('1');

    await loginAs(page, 'COL-SOUTH-01', '/collector');
    const deliveryRow = page.getByTestId(`delivery-row-${deliveryCode}`);
    await expect(deliveryRow).toContainText('recorded');

    await page.getByTestId(`delivery-select-${deliveryCode}`).check();
    await page.getByTestId('transfer-submit').click();
    await expect(deliveryRow).toContainText('transferred');

    // 3. Issue certificates (EDB PCC mark + SLSI consignment inspection).
    await loginAs(page, 'EDB-SIM', '/issuer/certs');
    await page.getByTestId('cert-submit').click();
    const edbStatus = page.getByTestId('cert-issue-status');
    await expect(edbStatus).toBeVisible();
    const pccMatch = ((await edbStatus.textContent()) ?? '').match(/Issued\s+(\S+)\./);
    expect(pccMatch?.[1]).toBeTruthy();
    const pccCertId = pccMatch![1]!;
    await expect(page.getByTestId(`cert-row-${pccCertId}`)).toContainText('active');

    await loginAs(page, 'SLSI-SIM', '/issuer/certs');
    await page.getByTestId('cert-batch-input').fill(batchId);
    await page.getByTestId('cert-submit').click();
    const slsiStatus = page.getByTestId('cert-issue-status');
    await expect(slsiStatus).toBeVisible();
    const slsiMatch = ((await slsiStatus.textContent()) ?? '').match(/Issued\s+(\S+)\./);
    expect(slsiMatch?.[1]).toBeTruthy();
    const slsiCertId = slsiMatch![1]!;
    await expect(page.getByTestId(`cert-row-${slsiCertId}`)).toContainText('active');

    // 4. Build, prove and publish batch (Exporter).
    await loginAs(page, 'EXP-SIM-01', '/exporter');
    await page.getByTestId(`exporter-delivery-${deliveryCode}`).check();
    await page.getByTestId(`exporter-cert-${pccCertId}`).check();
    await page.getByTestId(`exporter-cert-${slsiCertId}`).check();
    await page.getByTestId('batch-id-input').fill(batchId);
    await page.getByTestId('batch-submit').click();

    await expect(page.getByTestId('batch-result')).toHaveAttribute('data-status', 'published');
    await expect(page.getByTestId('batch-verify-link')).toBeVisible();

    // 5. Buyer verify via /verify lookup form -> all checks satisfied & no private data leaked.
    await page.goto('/verify');
    await page.getByTestId('verify-batch-input').fill(batchId);
    await page.getByTestId('verify-submit').click();
    await page.waitForURL(`**/verify/${encodeURIComponent(batchId)}`);

    await expect(page.getByTestId('verify-overall')).toHaveAttribute('data-overall', 'satisfied');
    await expect(page.getByTestId('verify-overall-title')).toHaveText('All checks passed');
    await expect(page.getByTestId('verify-claims')).toContainText('142.5 kg');
    await expect(page.getByTestId('verify-claims')).toContainText('Galle');
    await expect(page.getByTestId('verify-claims')).toContainText('100%');
    await expect(page.getByTestId('verify-claims')).toContainText('Yes');

    const bodyText = (await page.locator('body').textContent()) ?? '';
    expect(bodyText).not.toContain(producerCode);
    expect(bodyText).not.toContain(growerPhone);

    // 6. Revoke the EDB certificate -> buyer re-check immediately flips to not_satisfied.
    await loginAs(page, 'EDB-SIM', '/issuer/certs');
    await page.getByTestId(`cert-revoke-${pccCertId}`).click();
    await expect(page.getByTestId(`cert-row-${pccCertId}`)).toContainText('revoked');

    await page.goto(`/verify/${encodeURIComponent(batchId)}`);
    await expect(page.getByTestId('verify-overall')).toHaveAttribute('data-overall', 'not_satisfied');
    await expect(page.getByTestId('verify-overall-title')).toHaveText('Not verified');
    await expect(page.locator('[data-testid="check-row"][data-state="revoked"]').first()).toBeVisible();
  });
});
