import {test,expect} from '@playwright/test';
const ids=['cs-31a390d2b7f08ec2edb01da1b97e4b314d997111','cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770'];
const key='szyd-secret-entry-v1',hash='a7857c4d5b739ec6c337f919d5bdffaecdd66a3e3ea1b78e2d9f38f70fe6d461';
async function unlock(page:any){await page.addInitScript(([k,h]:string[])=>localStorage.setItem(k,h),[key,hash]);}
async function open(page:any){await page.getByTestId('cross-search-open-chooser').click();return page.getByRole('dialog',{name:'跨講搜尋'});}
test('未解鎖不請求 hidden 索引且課程仍為公開八門',async({page})=>{
 const requests:string[]=[];page.on('request',r=>requests.push(r.url()));
 await page.addInitScript(k=>localStorage.removeItem(k),key);await page.goto('');const panel=await open(page);
 await expect(panel.getByTestId('cross-search-course').locator('option')).toHaveCount(9);await expect(panel).toHaveAttribute('data-hidden-index','off');await expect(panel.getByTestId('cross-search-hidden-note')).toHaveCount(0);
 expect(requests.some(u=>u.includes('/search-index/hidden/'))).toBe(false);
});
test('已解鎖可搜尋隱藏正文，清除後移除隱藏範圍',async({page})=>{
 await unlock(page);await page.goto('');const panel=await open(page);
 await expect(panel.getByTestId('cross-search-course').locator('option')).toHaveCount(11);
 for(const id of ids)await expect(panel.locator(`option[value="${id}"]`)).toHaveCount(1);
 await expect(panel).toHaveAttribute('data-hidden-index','on');await expect(panel.getByTestId('cross-search-hidden-note')).toContainText('不是密碼保護');
 // 此詞已由 scope 分離單元測試確認：公開正文索引零命中。
 await panel.getByTestId('cross-search-course').selectOption('');
 await panel.getByTestId('cross-search-input').fill('歡喜欲見');await panel.getByTestId('cross-search-submit').click();
 await expect(panel.locator(`.cross-search-result[href*="course=${ids[0]}"]`).first()).toBeVisible();
 await expect(panel.getByTestId('cross-search-submit')).toBeEnabled();
 await panel.getByLabel('關閉跨講搜尋',{exact:true}).click();await page.getByTestId('secret-entry-clear').click();const locked=await open(page);
 await expect(locked.getByTestId('cross-search-course').locator('option')).toHaveCount(9);await expect(locked).toHaveAttribute('data-hidden-index','off');await expect(locked.getByTestId('cross-search-hidden-note')).toHaveCount(0);
});
for(const width of [320,375,390,430])test(`解鎖提示在 ${width}px 換行且觸控目標充足`,async({page})=>{
 await page.setViewportSize({width,height:844});await unlock(page);await page.goto('');const panel=await open(page);
 await expect(panel.getByTestId('cross-search-hidden-note')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 for(const button of [panel.getByLabel('關閉跨講搜尋',{exact:true}),panel.getByTestId('cross-search-submit')]){
  const box=await button.boundingBox();expect(box?.width).toBeGreaterThanOrEqual(44);expect(box?.height).toBeGreaterThanOrEqual(44);
 }
});
