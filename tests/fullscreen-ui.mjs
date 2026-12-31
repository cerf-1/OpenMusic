import assert from 'node:assert/strict';
// Optional browser regression; start npm start first.
// PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node tests/fullscreen-ui.mjs
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || '/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
try {
const page=await browser.newPage({viewport:{width:1440,height:1000}});
const playlist={id:'eafc1000-403b-400a-8bae-97f38b32ac23',name:'Test playlist',tracks:[]};
const errors=[];page.on('pageerror',e=>errors.push(e.message));
const first={video_id:'Abcdefghijk',title:`First song ${'LongTitle'.repeat(12)}`,artist:'First Artist '.repeat(12).trim(),duration_seconds:180,cover_link:'/assets/hero.png'};
const second={...first,video_id:'Lmnopqrstuv',title:'Second song',artist:'Second Artist',album:{title:'Second album'},cover_link:'/assets/cover-night.jpg'};
await page.addInitScript(()=>{
  const session=navigator.mediaSession;
  const setPosition=session.setPositionState.bind(session);
  session.setPositionState=state=>{
    setPosition(state);
    window.lastMediaPosition=state;
  };
});
const checkMediaSession=async track=>{
  const metadata=await page.evaluate(()=>{
    const {title,artist,album,artwork}=navigator.mediaSession.metadata;
    return {title,artist,album,cover:new URL(artwork[0].src).pathname,fullscreen:document.querySelector('.listening-art').src===artwork[0].src};
  });
  assert.deepEqual(metadata,{title:track.title,artist:track.artist,album:track.album?.title || '',cover:track.cover_link,fullscreen:true});
};
await page.route('**/api/v1/**',route=>{
  const path=new URL(route.request().url()).pathname;
  if(path.endsWith('/auth/me'))return route.fulfill({json:{user:{id:1,name:'Listener'},csrf_token:'test'}});
  if(path.endsWith('/likes') || path.endsWith('/follows'))return route.fulfill({json:{items:[],has_more:false}});
  if(path.endsWith('/listening'))return route.fulfill({json:{history:{},on_repeat:[]}});
  if(path.endsWith('/playlists'))return route.fulfill({json:{items:[playlist]}});
  if(path.endsWith(`/playlists/${playlist.id}/tracks`)){
    playlist.tracks.push(route.request().postDataJSON());
    return route.fulfill({status:204});
  }
  if(path.endsWith('/search'))return route.fulfill({json:{items:[first],page:1,has_more:false}});
  if(path.endsWith('/recommendations'))return route.fulfill({json:{items:[second]}});
  if(path.endsWith('/resolve'))return route.fulfill({json:{stream_url:'/audio-fixture.wav',duration_seconds:180}});
  if(path.endsWith('/artist'))return route.fulfill({json:{}});
  return route.fulfill({status:401,json:{}});
});
const metrics=()=>page.evaluate(()=>Object.fromEntries(['.main-play','.transport [data-action="previous"]','.shuffle-button'].map(sel=>{const el=document.querySelector(sel),s=getComputedStyle(el);return [sel,[s.width,s.height,s.color,s.backgroundColor,el.querySelector('svg').getBoundingClientRect().width]];})));
await page.goto(process.env.UI_TEST_ORIGIN || 'http://127.0.0.1:4173');
await page.locator('#quick-search-input').fill('First song');
await page.locator('#quick-search-input').press('Enter');
const recommendations=page.waitForResponse('**/api/v1/recommendations');
await page.locator('#quick-search-results .quick-search-play').click();
await recommendations;
await page.locator('.mini-art-button').click();
await page.locator('.listening-room').waitFor();
await checkMediaSession(first);
const particles=page.locator('.fullscreen-particles');
await page.waitForFunction(()=>document.querySelector('.fullscreen-particles')?.width>300);
const checkMetadataOverflow=()=>page.evaluate(()=>{
 const room=document.querySelector('.listening-room');
 const truncated=['#full-title','#full-artist'].every(selector=>{
  const element=document.querySelector(selector);
  const style=getComputedStyle(element);
  return style.textOverflow==='ellipsis' && style.whiteSpace==='nowrap'
    && element.scrollWidth>element.clientWidth;
 });
 return {truncated,verticalOverflow:room.scrollHeight>room.clientHeight};
});
assert.deepEqual(await checkMetadataOverflow(),{truncated:true,verticalOverflow:false});
const desktop=await metrics();
if(process.env.UI_SCREENSHOT_DIR)await page.screenshot({path:`${process.env.UI_SCREENSHOT_DIR}/fullscreen-desktop.png`});
for(const [width,height] of [[390,844],[320,568],[430,932],[720,540]]){
 await page.setViewportSize({width,height});
 await page.locator('.listening-controls .transport').waitFor();
 await page.waitForFunction(()=>{
   const room=document.querySelector('.listening-room');
   return room.scrollHeight===room.clientHeight;
 },null,{timeout:3000});
 assert.deepEqual(await checkMetadataOverflow(),{truncated:true,verticalOverflow:false});
 assert.deepEqual(await metrics(),desktop);
 const geometry=await page.evaluate(()=>{
 const rect=s=>{const r=document.querySelector(s).getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width}};
 return {details:rect('.listening-details'),like:rect('.listening-details .player-like'),timeline:rect('.listening-controls .timeline'),transport:rect('.listening-controls .transport'),wave:rect('.cover-wave'),art:rect('.listening-art'),overflow:document.querySelector('.listening-room').scrollWidth>innerWidth};
 });
 assert(!geometry.overflow);
 assert(geometry.like.x>geometry.details.x);
 assert(geometry.wave.bottom<=geometry.details.y+1,JSON.stringify(geometry));
 assert(geometry.details.bottom<=geometry.timeline.y);
 assert(geometry.timeline.bottom<=geometry.transport.y);
 assert(geometry.transport.bottom<=height,JSON.stringify(geometry));
 assert.equal(await page.locator('#volume, .volume-button, .queue-button').filter({visible:true}).count(),0);
 if(process.env.UI_SCREENSHOT_DIR)await page.screenshot({path:`${process.env.UI_SCREENSHOT_DIR}/fullscreen-${width}x${height}.png`});
 console.log(`Layout ${width}×${height}: passed`);
}
await page.setViewportSize({width:900,height:380});
await page.waitForFunction(()=>{
 const room=document.querySelector('.listening-room');
 return room.scrollHeight>room.clientHeight;
});
const canvasOffset=await particles.evaluate(canvas=>{
 const room=canvas.closest('.listening-room');
 room.scrollTop=room.scrollHeight;
 return {scroll:room.scrollTop,top:canvas.getBoundingClientRect().top-room.getBoundingClientRect().top};
});
assert(canvasOffset.scroll>0);
assert(Math.abs(canvasOffset.top)<1);
await page.setViewportSize({width:390,height:844});
await page.waitForTimeout(1400);
const particleFrame=await particles.evaluate(canvas=>canvas.toDataURL());
await page.waitForFunction(previous=>document.querySelector('.fullscreen-particles')?.toDataURL()!==previous,particleFrame);
await page.emulateMedia({reducedMotion:'reduce'});
await particles.waitFor({state:'detached'});
await page.emulateMedia({reducedMotion:'no-preference'});
await particles.waitFor();
await page.locator('.listening-room .shuffle-button').click();
assert.equal(await page.locator('.shuffle-button').getAttribute('aria-pressed'),'true');
await page.locator('.listening-room .repeat-button').click();
assert.equal(await page.locator('.repeat-button').getAttribute('aria-pressed'),'true');
const previousTitle=await page.locator('#full-title').textContent();
await page.locator('.listening-controls [data-action=next]').click();
await page.waitForFunction(title=>document.querySelector('#full-title').textContent!==title,previousTitle);
assert.equal(await page.locator('#full-title').textContent(),await page.locator('#player-title').textContent());
assert.notEqual(await page.locator('.fullscreen-menu').getAttribute('data-id'),'0');
await checkMediaSession(second);
await page.locator('#progress').fill('30');
assert.deepEqual(await page.evaluate(()=>window.lastMediaPosition),{duration:180,position:30,playbackRate:1});
// A 16:9 thumbnail with a square album between dark pillars, as on Android.
const thumbnail=await page.evaluate(()=>{
  const canvas=document.createElement('canvas');
  canvas.width=320;canvas.height=180;
  const context=canvas.getContext('2d');
  context.fillRect(0,0,320,180);
  context.fillStyle='white';
  context.fillRect(70,0,180,180);
  return canvas.toDataURL().split(',')[1];
});
await page.route('https://i.ytimg.com/**',route=>route.fulfill({
  contentType:'image/png',body:Buffer.from(thumbnail,'base64'),headers:{'Access-Control-Allow-Origin':'*'}
}));
await page.locator('#player-art').dispatchEvent('error');
await page.waitForFunction(()=>navigator.mediaSession.metadata.artwork[0].src.startsWith('data:image/jpeg'));
const crop=await page.evaluate(async()=>{
  const image=new Image();
  image.src=navigator.mediaSession.metadata.artwork[0].src;
  await image.decode();
  const canvas=document.createElement('canvas');
  canvas.width=image.width;canvas.height=image.height;
  const context=canvas.getContext('2d');
  context.drawImage(image,0,0);
  const pixels=context.getImageData(0,90,180,1).data;
  return [image.width,image.height,Math.min(...pixels)];
});
assert.deepEqual(crop,[180,180,255]);
assert.match(await page.locator('.listening-art').getAttribute('src'),/mqdefault\.jpg$/);
await page.locator('#player-art').dispatchEvent('error');
await page.waitForFunction(()=>document.querySelector('.listening-art').src.endsWith('/assets/hero.png'));
await checkMediaSession({...second,cover_link:'/assets/hero.png'});
await page.locator('.fullscreen-back').click();
assert.equal(await particles.count(),0);
assert.equal(await page.locator('.player .playback').count(),1);
assert.equal(await page.locator('.player .player-like').count(),1);
assert.equal(await page.locator('.player .player-tools').count(),1);
await page.locator('.mini-art-button').click();
await particles.waitFor();
await page.setViewportSize({width:1440,height:1000});
await page.locator('.player .playback').waitFor();
assert.equal(await page.locator('.player .playback').count(),1);
assert.equal(await page.locator('.player .queue-button').isVisible(),true);
assert.equal(await page.locator('#volume').isVisible(),true);
await page.locator('#volume').fill('0.3');
await page.setViewportSize({width:320,height:568});
const menuButton=page.locator('.fullscreen-menu');
const dropdown=page.locator('#fullscreen-track-options');
await menuButton.click();
await dropdown.waitFor();
assert.equal(await menuButton.getAttribute('aria-expanded'),'true');
const triggerBox=await menuButton.boundingBox();
const dropdownBox=await dropdown.boundingBox();
assert(dropdownBox.x>=0 && dropdownBox.x+dropdownBox.width<=320);
assert(dropdownBox.y>=triggerBox.y+triggerBox.height && dropdownBox.y+dropdownBox.height<=568);
assert.equal(await page.locator('.small-modal').count(),0);
await dropdown.getByRole('button',{name:'Play next'}).focus();
await page.keyboard.press('Escape');
assert.equal(await dropdown.isVisible(),false);
assert.equal(await menuButton.getAttribute('aria-expanded'),'false');
assert.equal(await menuButton.evaluate(button=>button===document.activeElement),true);
await menuButton.click();
assert.equal(await page.locator('.fullscreen-context, #full-context').count(),0);
await page.locator('#full-title').click();
assert.equal(await dropdown.isVisible(),false);
await menuButton.click();
const added=page.waitForResponse(response=>response.url().endsWith(`/playlists/${playlist.id}/tracks`));
await dropdown.getByRole('button',{name:'Test playlist'}).click();
await added;
assert.equal(await dropdown.isVisible(),false);
assert.equal(await page.locator('.listening-room').isVisible(),true);
assert.equal(playlist.tracks[0].title,await page.locator('#full-title').textContent());
await menuButton.click();
await dropdown.getByRole('button',{name:'Play next'}).click();
assert.equal(await dropdown.isVisible(),false);
assert.equal(await page.locator('.listening-room').isVisible(),true);
await page.setViewportSize({width:390,height:844});
await menuButton.click();
await dropdown.getByRole('button',{name:'Queue',exact:true}).click();
await page.locator('.queue-panel').waitFor();
await page.keyboard.press('Escape');
for(const width of [390,1440]){
 await page.setViewportSize({width,height:844});
 await page.locator('.mini-art-button').click();
 const artist=page.locator('#full-artist a');
 const name=await artist.textContent();
 if(width===390)await artist.click();
 else await artist.press('Enter');
 await page.locator('.listening-room').waitFor({state:'detached'});
 assert.equal(await page.locator('#artist-title').textContent(),name);
 await page.locator('.artist-back').click();
}
assert.deepEqual(errors,[]);
console.log('Particle lifecycle, controls, resize restoration, menu, queue, Escape, artist navigation and console: passed');
} finally { await browser.close(); }
