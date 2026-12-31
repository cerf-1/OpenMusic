// Optional browser regression: PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node tests/account-ui.mjs
// Run against npm start or the backend. API responses below are mocks.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || '/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
const origin=process.env.UI_TEST_ORIGIN || 'http://127.0.0.1:4173';
const errors=[];
try {
  const context=await browser.newContext();
  const page=await context.newPage();
  page.on('pageerror', error=>errors.push(error.message));
  await page.route('https://fonts.googleapis.com/**',route=>route.fulfill({contentType:'text/css',body:''}));
  let user=null,failSave=false,failLogout=false,resolveCalls=[];
  const avatarUrl='https://cdn4.telesco.pe/file/test_listener.jpg';
  let avatarAvailable=false;
  await page.route(avatarUrl,route=>avatarAvailable
    ? route.fulfill({path:fileURLToPath(new URL('../dist/assets/cover-coast.jpg',import.meta.url)),contentType:'image/jpeg'})
    : route.fulfill({status:404}));
  const saved={track:[],album:[]};
  const json=(route,status,data)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
  await page.route('**/api/v1/**',async route=>{
    const request=route.request(),url=new URL(request.url()),path=url.pathname;
    if(path.endsWith('/auth/me'))return json(route,user?200:401,user?{user,csrf_token:'csrf'}:{error:{message:'Sign in with Telegram'}});
    if(path.endsWith('/auth/telegram/start'))return route.fulfill({status:204});
    if(path.endsWith('/auth/logout')){
      assert.equal(request.method(),'POST');
      assert.equal(request.headers()['x-csrf-token'],'csrf');
      if(failLogout)return json(route,503,{error:{message:'Could not log out. Try again.'}});
      user=null;
      return route.fulfill({status:204});
    }
    if(path.endsWith('/resolve')){resolveCalls.push(request.postDataJSON());return json(route,502,{error:{message:'Test stream unavailable'}});}
    if(path.endsWith('/search'))return json(route,200,{items:[{video_id:'Zbcdefghijk',title:'Search song',artist:'Artist',duration_seconds:125}],has_more:false,page:1});
    if(path.endsWith('/listening'))return json(route,200,{history:{},on_repeat:[]});
    if(path.endsWith('/recommendations')||path.endsWith('/follows')||path.endsWith('/playlists'))return json(route,200,{items:[]});
    if(path.endsWith('/discovery'))return json(route,200,{artists:[],albums:[]});
    if(path==='/api/v1/likes')return json(route,200,{items:saved[url.searchParams.get('type')],has_more:false});
    if(path.startsWith('/api/v1/likes/')){
      assert.equal(request.headers()['x-csrf-token'],'csrf');
      const [type,source,source_id]=path.slice('/api/v1/likes/'.length).split('/');
      if(failSave)return json(route,503,{error:{message:'The database is unavailable.'}});
      if(request.method()==='DELETE')saved[type]=saved[type].filter(item=>item.source_id!==source_id);
      else if(!saved[type].some(item=>item.source_id===source_id))saved[type].unshift({type,source,source_id,...request.postDataJSON()});
      return request.method()==='DELETE'?route.fulfill({status:204}):json(route,200,{saved:true});
    }
    return route.abort();
  });
  await page.goto(origin);
  const accountStatus=page.locator('#account-status');
  await accountStatus.waitFor({state:'attached'});
  assert.equal(await accountStatus.textContent(),'');
  const signIn=page.getByRole('dialog',{name:'Sign in'});
  const sidebarGuest=page.locator('.sidebar').getByRole('button',{name:'Guest',exact:true});
  const expectTelegramLogin=async button=>{
    const [request]=await Promise.all([
      page.waitForRequest(request=>new URL(request.url()).pathname==='/api/v1/auth/telegram/start'),
      button.click()
    ]);
    assert.equal(request.isNavigationRequest(),true);
    assert.equal(request.frame(),page.mainFrame());
    assert.equal(await signIn.count(),0);
  };
  const menu=page.getByRole('menu',{name:'Account'});
  const settings=menu.getByRole('menuitem',{name:'Settings',exact:true});
  const logout=menu.getByRole('menuitem',{name:'Log Out',exact:true});
  const settingsHeading=page.getByRole('heading',{name:'Settings',exact:true});
  const libraryHeading=page.getByRole('heading',{name:'Your Library',exact:true});
  const search=async()=>{
    const input=page.getByRole('searchbox',{name:'Search music',exact:true});
    await input.fill('Search song');
    await input.press('Enter');
    await page.locator('#quick-search-results').getByRole('button',{name:'Search song',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('#player-title').textContent==='Search song');
  };
  const heart=page.locator('.player-like');
  await expectTelegramLogin(page.getByRole('button',{name:'Sign up',exact:true}));
  await expectTelegramLogin(page.getByRole('button',{name:'Log in',exact:true}));
  await expectTelegramLogin(page.locator('.sidebar').getByRole('button',{name:'Create playlist',exact:true}));
  await page.locator('.nav-item[data-view="library"]').click();
  await libraryHeading.waitFor();
  assert.equal(await sidebarGuest.getAttribute('aria-haspopup'),null);
  await expectTelegramLogin(sidebarGuest);
  const response=await page.goto(new URL('/settings',origin).href);
  assert.equal(response.status(),200);
  assert.equal(new URL(page.url()).pathname,'/settings');
  await settingsHeading.waitFor();
  await expectTelegramLogin(page.getByRole('button',{name:'Sign in',exact:true}));
  await page.locator('.nav-item[data-view="home"]').click();
  await search();
  await expectTelegramLogin(heart);
  assert.equal(saved.track.length,0);
  // Enter an account with a persisted YouTube favorite; no search is needed.
  user={id:1,name:'Test Listener',username:'listener',avatar:avatarUrl};
  saved.track=[{type:'track',source:'youtube',source_id:'Abcdefghijk',title:'Saved YouTube',artist:'Remote Artist',cover:'https://i.ytimg.com/vi/Abcdefghijk/mqdefault.jpg',duration_seconds:123}];
  await page.reload();
  const profile=page.locator('.sidebar').getByRole('button',{name:'Test Listener',exact:true});
  const topbarProfile=page.locator('.topbar .profile-avatar');
  await profile.waitFor();
  await page.waitForFunction(()=>[...document.querySelectorAll('.profile-avatar')]
    .every(avatar=>avatar.textContent==='T'));
  avatarAvailable=true;
  await page.reload();
  await profile.waitFor();
  await page.waitForFunction(url=>[...document.querySelectorAll('.profile-avatar')]
    .every(avatar=>avatar.firstElementChild?.src===url && avatar.firstElementChild.naturalWidth>0),avatarUrl);
  assert.equal(await topbarProfile.getAttribute('aria-label'),'Test Listener');
  await page.locator('[data-action="navigate"][data-view="liked"]').first().click();
  await page.getByText('Saved YouTube',{exact:true}).waitFor();
  await page.locator('.track-text').click();
  await page.waitForFunction(()=>document.querySelector('#player-title').textContent==='Saved YouTube');
  assert.deepEqual(resolveCalls.filter(call=>call.video_id==='Abcdefghijk'),[{video_id:'Abcdefghijk'}]);
  // Failed saves leave the old state and display an error next to the action.
  const topbar=page.locator('.topbar');
  assert.equal(await topbar.isVisible(),false);
  await page.keyboard.press('Control+k');
  assert.equal(await topbar.isVisible(),true);
  assert.equal(await page.locator('#quick-search-input').evaluate(input=>document.activeElement===input),true);
  await search();
  failSave=true;
  await heart.click();
  await page.locator('.player .favorite-error').waitFor();
  assert.equal(await heart.getAttribute('aria-pressed'),'false');
  failSave=false;
  await heart.click();
  await page.waitForFunction(()=>document.querySelector('.player-like').getAttribute('aria-pressed')==='true');
  await page.locator('.nav-item[data-view="library"]').click();
  await libraryHeading.waitFor();
  await profile.click();
  assert.deepEqual(await menu.getByRole('menuitem').allTextContents(),['Settings','Log Out']);
  assert.equal(await logout.isEnabled(),true);
  assert.equal(await settings.evaluate(item=>item===document.activeElement),true);
  const [menuBox,profileBox]=await Promise.all([menu.boundingBox(),profile.boundingBox()]);
  assert.ok(menuBox.y+menuBox.height<profileBox.y);
  await page.keyboard.press('ArrowDown');
  assert.equal(await logout.evaluate(item=>item===document.activeElement),true);
  await page.keyboard.press('Escape');
  await menu.waitFor({state:'hidden'});
  assert.equal(await profile.evaluate(button=>button===document.activeElement),true);
  await profile.click();
  await libraryHeading.click();
  await menu.waitFor({state:'hidden'});
  await profile.press('Enter');
  await settings.press('Enter');
  await settingsHeading.waitFor();
  assert.equal(new URL(page.url()).pathname,'/settings');
  await page.goBack();
  await libraryHeading.waitFor();
  await page.goForward();
  await settingsHeading.waitFor();
  // The signed-in mobile avatar opens the account menu below its trigger.
  const desktopViewport=page.viewportSize();
  await page.setViewportSize({width:390,height:844});
  await page.locator('.mobile-nav [data-view="home"]').click();
  await topbarProfile.click();
  const [mobileMenu,mobileProfile]=await Promise.all([menu.boundingBox(),topbarProfile.boundingBox()]);
  assert.ok(mobileMenu.y>mobileProfile.y+mobileProfile.height);
  assert.ok(mobileMenu.x>=0 && mobileMenu.x+mobileMenu.width<=390);
  await settings.click();
  await settingsHeading.waitFor();
  await page.setViewportSize(desktopViewport);
  await page.getByRole('button',{name:'Refresh library'}).waitFor();
  failLogout=true;
  await profile.click();
  await logout.click();
  await page.getByText('Could not log out. Try again.',{exact:true}).waitFor();
  assert.equal(await profile.isVisible(),true);
  failLogout=false;
  await profile.click();
  await logout.click();
  await page.getByText('Could not log out. Try again.',{exact:true}).waitFor({state:'hidden'});
  await settingsHeading.waitFor();
  await sidebarGuest.waitFor();
  await expectTelegramLogin(sidebarGuest);
  assert.equal(await page.locator('.profile-avatar img').count(),0);
  await page.locator('[data-action="navigate"][data-view="liked"]').first().click();
  assert.equal(await page.locator('.track-row').count(),0);
  assert.equal(await page.getByText('Saved YouTube',{exact:true}).count(),0);
  await page.locator('.nav-item[data-view="library"]').click();
  await libraryHeading.waitFor();
  assert.equal(await page.getByRole('button',{name:'Liked Albums'}).count(),0);
  await page.setViewportSize({width:390,height:844});
  assert.equal(await topbar.isVisible(),false);
  await page.locator('.mobile-nav [data-view="home"]').click();
  assert.equal(await topbar.isVisible(),true);
  const mobileGuest=topbar.getByRole('button',{name:'Guest',exact:true});
  assert.equal(await mobileGuest.getAttribute('aria-haspopup'),null);
  await expectTelegramLogin(mobileGuest);
  await page.goto(new URL('/settings',origin).href);
  await settingsHeading.waitFor();
  if(process.env.UI_SCREENSHOT_DIR)await page.screenshot({animations:'disabled',path:`${process.env.UI_SCREENSHOT_DIR}/openmusic-mobile.png`});
  await expectTelegramLogin(page.getByRole('button',{name:'Sign in',exact:true}));
  assert.deepEqual(errors,[]);
  console.log('Browser account regression passed: Settings routing, profile menu, login, logout and favorite retries on desktop and mobile.');
  await context.close();
} finally { await browser.close(); }
