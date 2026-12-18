const { chromium, expect } = require('@playwright/test');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');
const credentials=JSON.parse(readFileSync('.local/development.json','utf8'));
const api=process.env.JUGUANG_TEST_API;
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(api),'This browser check requires the isolated local test API');
(async()=>{
 const browser=await chromium.launch({headless:true});
 try {
  const page=await browser.newPage({viewport:{width:1366,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/admin/v1/**',async route=>{
   const url=new URL(route.request().url());
   await route.fulfill({response:await route.fetch({url:api+url.pathname+url.search})});
  });
  await page.goto('http://127.0.0.1:5173');
  await page.getByLabel('账号',{exact:true}).fill('editor');
  await page.getByLabel('密码',{exact:true}).fill(credentials.DRAMA_EDITOR_PASSWORD);
  await page.getByRole('button',{name:'进入工作空间',exact:true}).click();
  await page.getByRole('button',{name:'内容库',exact:true}).click();
  const protectedRow=page.getByTestId('content-'+process.env.JUGUANG_TEST_PUBLISHED);
  await expect(protectedRow).toBeVisible();
  await expect(protectedRow.getByRole('button',{name:'删除',exact:true})).toHaveCount(0);
  const row=page.getByTestId('content-'+process.env.JUGUANG_TEST_CONTENT);
  await row.getByRole('button',{name:'删除',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'删除作品',exact:true});
  await expect(dialog).toContainText('定时上线任务将同步取消');
  await expect(dialog.getByRole('button',{name:'取消',exact:true})).toBeFocused();
  const notice=await dialog.locator('.package-delete-notice').boundingBox();
  const footer=await dialog.locator('.package-form-footer').boundingBox();
  assert(footer.y-notice.y-notice.height>=23);
  await dialog.screenshot({path:'.local/content-delete-dialog.png'});
  await dialog.getByRole('button',{name:'取消',exact:true}).click();
  await expect(row).toBeVisible();
  await row.getByRole('button',{name:'删除',exact:true}).click();
  await dialog.getByRole('button',{name:'删除作品',exact:true}).click();
  await expect(row).toHaveCount(0);
  await expect(protectedRow).toBeVisible();
  assert.deepEqual(errors,[]);
  console.log('PASS: content delete button, protected published work, styled confirmation, cancel and confirmed delete. All changes target the isolated API.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
