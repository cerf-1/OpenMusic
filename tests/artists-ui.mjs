// Start npm start, then PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node tests/artists-ui.mjs
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || '/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
try {
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let failArtist=true,failHeader=true,failMore=true;
  const collab=[
    {name:'VILLIAN',browse_id:'UC'+'a'.repeat(22)},
    {name:'madk1d',browse_id:'UC'+'b'.repeat(22)}
  ];
  const remote={name:'Remote <Artist>',browse_id:'UCfRoOGGP0qMFHK7sYiL34_g'};
  const firstSong={video_id:'Abcdefghijk',title:'First song',artist:remote.name,
    artist_browse_id:remote.browse_id,duration_seconds:150,cover_link:'/assets/cover-forest.jpg'};
  const rankedTracks=[firstSong,...Array.from({length:17},(_,index)=>({
    ...firstSong,video_id:String(index+2).padStart(11,'0'),title:`Song #${index+2}`
  }))];
  const catalogRequests=[];
  const headerRequests=[];
  await page.route('https://fonts.googleapis.com/**',route=>route.fulfill({contentType:'text/css',body:''}));
  await page.addInitScript(song=>{
    const now=Date.now();
    const day=Math.floor(now/86400000);
    sessionStorage.setItem('openmusic-guest-listening:v1',JSON.stringify({
      [song.video_id]:{track:song,lastPlayed:now,days:{[day]:1}}
    }));
  },firstSong);
  await page.route('**/api/v1/**',async route=>{
    if(route.request().url().endsWith('/artist')) {
      const request=route.request().postDataJSON();
      headerRequests.push(request);
      if(collab.some(credit=>credit.name===request.name))return route.fulfill({json:{name:request.name,browse_id:request.browse_id}});
      if(failHeader)return route.fulfill({status:503,json:{error:{message:'Profile temporarily unavailable'}}});
      return route.fulfill({json:{browse_id:'UCfRoOGGP0qMFHK7sYiL34_g',name:'Remote <Artist>',header_image:'/assets/cover-forest.jpg'}});
    }
    if(route.request().url().endsWith('/artist/catalog')) {
      const {name,page:catalogPage}=route.request().postDataJSON();
      if(name!==remote.name)return route.fulfill({json:{tracks:[],albums:[],has_more:false}});
      catalogRequests.push(catalogPage);
      if(failArtist || (catalogPage===2 && failMore))return route.fulfill({status:503,json:{error:{message:'Test catalog unavailable'}}});
      return route.fulfill({json:{tracks:rankedTracks.slice((catalogPage-1)*8,catalogPage*8),
        albums:catalogPage===1?[{id:'MPRE_test',title:'Test album',artist_credits:[remote]}]:[],has_more:catalogPage<3}});
    }
    if(route.request().url().endsWith('/search')) {
      const {query,page:resultPage,mode}=route.request().postDataJSON();
      if(mode==='artists')return route.fulfill({json:{items:[{id:remote.browse_id,title:remote.name}],has_more:false}});
      if(query==='collab'){
        return route.fulfill({json:{items:[{video_id:'Cbcdefghijk',title:'Together',artist:'VILLIAN, madk1d',
          artist_credits:collab,cover_link:firstSong.cover_link}],page:resultPage,has_more:false}});
      }
      return route.fulfill({json:{items:[firstSong],page:resultPage,has_more:false}});
    }
    return route.fulfill({status:401,json:{}});
  });
  await page.goto(process.env.UI_TEST_ORIGIN || 'http://127.0.0.1:4173');
  const quickInput=page.locator('#quick-search-input');
  const topbar=page.locator('.topbar');
  const quickTrack=page.locator('.quick-search-track');
  const quickArtist=quickTrack.locator('.track-artist');
  const artistTab=page.getByRole('button',{name:'Artists',exact:true});
  const remoteResult=page.locator('.quick-search-catalog').getByText(remote.name,{exact:true});
  async function search(query){
    await quickInput.fill(query);
    await quickInput.press('Enter');
    if(await artistTab.isVisible() && await artistTab.getAttribute('aria-pressed')==='true'){
      await page.getByRole('button',{name:'Tracks',exact:true}).click();
    }
    await quickTrack.first().waitFor();
  }
  assert.equal(await page.locator('.artist-card').count(),0);
  const rowSize=locator=>locator.evaluate(row=>{
    const cover=row.querySelector('.track-thumb img');
    return [row.offsetHeight,cover.offsetWidth,cover.offsetHeight,
      getComputedStyle(row.querySelector('.track-title')).fontSize,
      getComputedStyle(row.querySelector('.track-artist')).fontSize];
  });
  for(const width of [1440,320]){
    await page.setViewportSize({width,height:900});
    await page.locator('[data-action="navigate"][data-view="library"]:visible').click();
    const librarySize=await rowSize(page.locator('[data-library-tracks="recent"] .track-row').first());
    await page.getByRole('button',{name:'Search',exact:true}).click();
    const avatar=topbar.locator('.profile-avatar');
    const searchForm=page.locator('#quick-search-form');
    const initialWidth=(await searchForm.boundingBox()).width;
    const waitForSearchWidth=width=>page.waitForFunction(
      width=>document.querySelector('#quick-search-form').getBoundingClientRect().width===width,width
    );
    if(width===320){
      assert.equal(await avatar.isVisible(),true);
      const expandedWidth=(await topbar.locator('.topbar-actions').boundingBox()).width;
      await quickInput.click();
      assert.equal(await avatar.isVisible(),false);
      await waitForSearchWidth(expandedWidth);
      await quickInput.press('Escape');
      assert.equal(await avatar.isVisible(),true);
      await waitForSearchWidth(initialWidth);
      await quickInput.click();
      await page.locator('#content').click();
      assert.equal(await avatar.isVisible(),true);
      await waitForSearchWidth(initialWidth);
    }
    await search('remote');
    if(width===320)assert.equal(await avatar.isVisible(),false);
    else assert.equal((await searchForm.boundingBox()).width,initialWidth);
    assert.deepEqual(await rowSize(quickTrack),librarySize);
    assert.equal(await quickArtist.textContent(),remote.name);
    assert.equal(await quickArtist.locator('a').count(),0);
    await quickTrack.locator('[data-action="track-menu"]').click();
    await page.locator('.row-track-options').waitFor();
    await page.keyboard.press('Escape');
    await quickArtist.click();
    assert.equal(await topbar.isVisible(),true);
    assert.equal(await quickTrack.isVisible(),false);
    assert.equal(await page.locator('#artist-title').count(),0);
    assert.equal(await page.locator('#player-title').textContent(),firstSong.title);
    await waitForSearchWidth(initialWidth);
    if(width===320)assert.equal(await avatar.isVisible(),true);
  }
  await page.setViewportSize({width:1440,height:1000});
  await search('remote');
  await artistTab.click();
  await remoteResult.click();
  assert.equal(await page.locator('#artist-title').textContent(),'Remote <Artist>');
  assert.equal(await topbar.isVisible(),false);
  const headerRetry=page.locator('[data-action="artist-header-retry"]');
  await headerRetry.waitFor();
  assert.equal(await page.locator('.artist-header-image').count(),0);
  failHeader=false;await headerRetry.click();
  await page.locator('.artist-header-image').waitFor();
  await page.locator('.artist-header-image').evaluate(img=>img.decode());
  assert.equal(await page.locator('.artist-header-image').getAttribute('src'),'/assets/cover-forest.jpg');
  assert.equal(headerRequests[0].browse_id,'UCfRoOGGP0qMFHK7sYiL34_g');
  for(const width of [1857,1440,390,320]){
    await page.setViewportSize({width,height:844});
    const layout=await page.evaluate(()=>{
      const bounds=selector=>document.querySelector(selector).getBoundingClientRect().toJSON();
      return {
        hero:bounds('.artist-hero'), image:bounds('.artist-header-image'),
        shell:bounds('.main-shell'), actions:bounds('.artist-actions'),
        overflow:document.documentElement.scrollWidth>innerWidth
      };
    });
    assert.equal(layout.hero.left,layout.shell.left);
    assert.equal(layout.hero.right,width);
    assert.equal(layout.hero.top,layout.shell.top);
    assert.deepEqual(layout.image,layout.hero);
    assert.ok(layout.hero.height<=(width<=720?340:400));
    assert.equal(layout.hero.bottom,layout.actions.top);
    assert.equal(layout.overflow,false);
    if(process.env.UI_SCREENSHOT_DIR)await page.screenshot({path:`${process.env.UI_SCREENSHOT_DIR}/artist-header-${width}.png`});
  }
  await page.setViewportSize({width:1440,height:1000});
  const tracksRetry=page.locator('[data-action="artist-retry"]');
  await tracksRetry.waitFor();
  failArtist=false;
  await tracksRetry.click();
  const titles=page.locator('#artist-track-list .track-title');
  const more=page.getByRole('button',{name:'Show more',exact:true});
  async function assertTrackCount(count){
    await titles.nth(count-1).waitFor();
    assert.deepEqual(await titles.allTextContents(),rankedTracks.slice(0,count).map(track=>track.title));
  }
  await assertTrackCount(8);
  assert.deepEqual(catalogRequests,[1,1]);
  await more.click();
  await page.getByText('Test catalog unavailable',{exact:true}).waitFor();
  await assertTrackCount(8);
  failMore=false;
  await more.click();
  await assertTrackCount(16);
  await more.click();
  await assertTrackCount(18);
  assert.equal(await more.isVisible(),false);
  assert.deepEqual(catalogRequests,[1,1,2,2,3]);
  await page.getByRole('button',{name:'Albums',exact:true}).click();
  await page.getByText('Test album',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Tracks',exact:true}).click();
  await assertTrackCount(18);
  await page.locator('#artist-track-list [data-action="track-menu"]').first().click();
  await page.locator('.row-track-options').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('[data-action="artist-back"]').click();
  assert.equal(await topbar.isVisible(),true);
  assert.equal(await quickInput.inputValue(),'remote');
  await search('remote');
  assert.equal(await quickTrack.locator('.track-title').textContent(),'First song');
  await artistTab.click();
  await remoteResult.click();
  assert.equal(await page.locator('.artist-header-image').getAttribute('src',{timeout:3000}),'/assets/cover-forest.jpg');
  await page.locator('.artist-header-image').evaluate(img=>img.decode());
  assert.equal(headerRequests.length,2);
  await page.locator('.nav-item[data-view="home"]').click();
  assert.equal(await page.locator('.artist-card').count(),0);
  await search('collab');
  assert.equal(await quickArtist.textContent(),collab.map(credit=>credit.name).join(', '));
  assert.equal(await quickArtist.locator('a').count(),0);
  await page.locator('.quick-search-play').click();
  const playerLinks=page.locator('#player-artist a');
  assert.deepEqual(await playerLinks.allTextContents(),collab.map(credit=>credit.name));
  for(const credit of collab){
    const link=playerLinks.getByText(credit.name,{exact:true});
    const request=page.waitForRequest(req=>req.url().endsWith('/artist')&&req.postDataJSON().name===credit.name);
    await link.click();
    assert.deepEqual((await request).postDataJSON(),credit);
    assert.equal(await page.locator('#artist-title').textContent(),credit.name);
    assert.equal(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('browse_id'),credit.browse_id);
    await page.locator('.artist-back').click();
  }
  const direct=await playerLinks.last().getAttribute('href');
  await page.locator('.mini-art-button').click();
  assert.deepEqual(await page.locator('#full-artist a').allTextContents(),collab.map(credit=>credit.name));
  await page.locator('#full-artist a').last().click();
  assert.equal(await page.locator('#artist-title').textContent(),'madk1d');
  await page.locator('.artist-back').click();
  await playerLinks.first().click();
  assert.equal(await page.locator('#artist-title').textContent(),'VILLIAN');
  const directPage=await browser.newPage();
  await directPage.route('**/api/v1/**',async route=>{
    const request=route.request();
    if(request.url().endsWith('/artist'))return route.fulfill({json:{name:request.postDataJSON().name}});
    if(request.url().endsWith('/search'))return route.fulfill({json:{items:[],has_more:false}});
    return route.fulfill({status:401,json:{}});
  });
  await directPage.goto(new URL(direct,page.url()).href);
  assert.equal(await directPage.locator('#artist-title').textContent(),'madk1d');
  assert.equal(await directPage.locator('.topbar').isVisible(),false);
  await directPage.close();
  assert.deepEqual(errors,[]);
  console.log('Artist browser regression passed: ranked track pagination and retry, albums, navigation, responsive layout, search restoration, menus.');
} finally { await browser.close(); }
