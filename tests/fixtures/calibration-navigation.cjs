'use strict';

async function openCalibrationSection(page, section, {all = false} = {}) {
  const root = page.locator('#calibrate-view');
  if (!await root.isVisible()) await page.evaluate(() => window.deck.page('calibrate'));
  const legacy = root.locator('#cal-tab-' + section);
  if (await legacy.isVisible()) {
    await legacy.click();
    return;
  }
  const nested = root.locator('#cal-robot-' + section);
  if (!await nested.isVisible()) await root.getByRole('tab', {name: 'Robot', exact: true}).click();
  await nested.click();
  if (section === 'mechanisms' && all) {
    const expand = root.locator('#cal-mech-all[aria-expanded=false]:visible');
    if (await expand.count()) await expand.click();
  }
}

module.exports = {openCalibrationSection};
