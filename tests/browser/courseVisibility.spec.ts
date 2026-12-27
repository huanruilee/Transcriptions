import {test,expect} from '@playwright/test';
const hidden=['cs-31a390d2b7f08ec2edb01da1b97e4b314d997111','cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770'];
test('unlisted courses stay out of chooser, recents and global search',async({page})=>{
 await page.addInitScript(ids=>localStorage.setItem('szyd-recent-courses',JSON.stringify(ids)),hidden);
 await page.goto('');
 await expect(page.locator('.course-choice')).toHaveCount(8);
 await expect(page.locator('.chooser-recent')).toHaveCount(0);
 await expect(page.locator('#course-robots')).toHaveCount(0);
 for(const term of ['朝聖前行','朝聖正行']){
  await page.getByLabel('搜尋課程',{exact:true}).fill(term);
  await expect(page.locator('.course-choice')).toHaveCount(0);
 }
 await page.getByTestId('cross-search-open-chooser').click();
 const panel=page.getByRole('dialog',{name:'跨講搜尋'});
 await expect(panel.getByTestId('cross-search-course').locator('option')).toHaveCount(9);
 for(const id of hidden)await expect(panel.getByTestId('cross-search-course').locator(`option[value="${id}"]`)).toHaveCount(0);
 for(const term of ['朝聖前行','朝聖正行']){
  await panel.getByTestId('cross-search-input').fill(term);
  await panel.getByTestId('cross-search-submit').click();
  await expect(panel.getByTestId('cross-search-submit')).toBeEnabled();
  // Complete every batch: other courses may legitimately mention these names.
  for(let batch=0;await panel.locator('.cross-search-continue').count();batch++){
   expect(batch).toBeLessThan(30);
   await panel.locator('.cross-search-continue').click();
   await expect(panel.getByTestId('cross-search-submit')).toBeEnabled();
  }
  await expect(panel.getByRole('status')).not.toContainText('目前已查範圍');
  for(const id of hidden)await expect(panel.locator(`.cross-search-result[href*="course=${id}"]`)).toHaveCount(0);
  if(term==='朝聖正行')await expect(panel.locator('.cross-search-result')).toHaveCount(0);
  // 朝聖前行 is also mentioned in the public study-group course; retain those hits.
  if(term==='朝聖前行')for(const hit of await panel.locator('.cross-search-result').all())await expect(hit).toHaveAttribute('href',/course=shi-liang-lun-study-group-2025/);
 }
 // Other courses retain real body search and deep links.
 await panel.getByTestId('cross-search-course').selectOption('san-zhu-yao-dao');
 await panel.getByTestId('cross-search-input').fill('菩提心');
 await panel.getByTestId('cross-search-submit').click();
 await expect(panel.locator('.cross-search-result').first()).toBeVisible();
 await expect(panel.locator('.cross-search-result').first()).toHaveAttribute('href',/course=san-zhu-yao-dao/);
});
for(const id of hidden)test(`direct link remains readable and noindex follows SPA navigation: ${id}`,async({page})=>{
 const previous=['si-fa-yin','san-zhu-yao-dao','ru-zhong-lun'];
 await page.addInitScript(ids=>localStorage.setItem('szyd-recent-courses',JSON.stringify(ids)),previous);
 const response=await page.goto(`?course=${id}#session-01`);
 expect(response?.status()).toBe(200);
 await expect(page.locator('.session-article-title')).toBeVisible();
 await expect(page.locator('.paragraph-block').first()).toBeVisible();
 expect((await page.locator('.paragraph-block').first().innerText()).length).toBeGreaterThan(20);
 await expect(page.locator('#course-select')).toHaveValue(id);
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('szyd-recent-courses') || '[]'))).toEqual(previous);
 await expect(page.locator('#course-robots')).toHaveAttribute('content','noindex, follow');
 // The session hash route still loads another lecture.
 const firstTitle=await page.locator('.session-article-title').innerText();
 await page.evaluate(()=>{location.hash='session-02';});
 await expect(page.locator('.session-article-title')).not.toHaveText(firstTitle);
 await expect(page.locator('.paragraph-block').first()).toBeVisible();
 await expect(page.locator('#course-robots')).toHaveAttribute('content','noindex, follow');
 // Switching to a listed course clears only the course-specific noindex.
 if(!await page.locator('#course-select').isVisible())await page.locator('#sidebar-toggle').click();
 await page.locator('#course-select').selectOption('si-fa-yin');
 await expect(page.locator('#course-robots')).toHaveCount(0);
 await expect(page.locator('.paragraph-block').first()).toBeVisible();
 await expect(page).toHaveURL(/course=si-fa-yin/);
});

for(const retired of ['chao-sheng-qian-xing-2026','20261129-chaosheng-zhengxing'])test(`retired course link opens chooser without redirect: ${retired}`,async({page})=>{
 const requests:string[]=[];
 page.on('request',request=>requests.push(request.url()));
 await page.goto(`?course=${retired}#session-16`);
 await expect(page.locator('.course-choice')).toHaveCount(8);
 await expect(page.locator('.session-article-title')).toHaveCount(0);
 expect(new URL(page.url()).searchParams.get('course')).toBe(retired);
 expect(requests.some(url=>url.includes('/sessions/'))).toBe(false);
});

const SECRET_KEY='szyd-secret-entry-v1';
const SECRET_HASH='a7857c4d5b739ec6c337f919d5bdffaecdd66a3e3ea1b78e2d9f38f70fe6d461';
test('homepage secret entry: wrong phrase is rejected, note does not claim password protection',async({page})=>{
 await page.goto('');
 await expect(page.locator('.course-choice')).toHaveCount(8);
 await expect(page.getByTestId('secret-entry-input')).toBeVisible();
 await expect(page.locator('.chooser-secret-note')).toContainText('不是密碼保護');
 await page.getByTestId('secret-entry-input').fill('not-the-secret');
 await page.getByTestId('secret-entry-submit').click();
 await expect(page.getByTestId('secret-entry-error')).toBeVisible();
 await expect(page.locator('.course-choice')).toHaveCount(8);
 expect(await page.evaluate(key=>localStorage.getItem(key),SECRET_KEY)).toBeNull();
});
test('homepage secret entry: remembered device shows hidden courses; clearing hides them again',async({page})=>{
 await page.addInitScript(([key,hash])=>localStorage.setItem(key,hash),[SECRET_KEY,SECRET_HASH]);
 await page.goto('');
 await expect(page.locator('.course-choice')).toHaveCount(10);
 const chooser=page.locator('#course-chooser');
 await expect(chooser).toContainText('朝聖前行課程');
 await expect(chooser).toContainText('20261129-朝聖正行開示');
 await expect(page.getByTestId('secret-entry-unlocked')).toContainText('2 門');
 await page.getByTestId('secret-entry-clear').click();
 await expect(page.locator('.course-choice')).toHaveCount(8);
 await expect(page.getByTestId('secret-entry-input')).toBeVisible();
 expect(await page.evaluate(key=>localStorage.getItem(key),SECRET_KEY)).toBeNull();
 // Unlock again via persisted state, then open a hidden course from the chooser grid.
 await page.evaluate(([key,hash])=>localStorage.setItem(key,hash),[SECRET_KEY,SECRET_HASH]);
 await page.reload();
 await expect(page.locator('.course-choice')).toHaveCount(10);
 await page.locator('.course-choice',{hasText:'朝聖前行課程'}).click();
 await expect(page.locator('.session-article-title')).toBeVisible();
 await expect(page).toHaveURL(/course=cs-31a390d2b7f08ec2edb01da1b97e4b314d997111/);
 await expect(page.locator('#course-robots')).toHaveAttribute('content','noindex, follow');
});
