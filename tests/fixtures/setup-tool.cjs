'use strict';
async function openSetupTool(page,tool){
  if(await page.locator('#setup-view').isHidden())await page.click('#robot-setup-tab');
  const tools=page.locator('#setup-tools');
  if(await tools.isHidden())await page.getByRole('button',{name:'Robot tools',exact:true}).click();
  await tools.locator(`[data-flow="${tool}"]`).click();
}
module.exports={openSetupTool};
