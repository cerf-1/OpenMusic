// Run against npm start. The browser plays a silent WAV through the real audio element.
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || '/usr/bin/google-chrome'});
const origin=process.env.UI_TEST_ORIGIN || 'http://127.0.0.1:4173';
const song={video_id:'Abcdefghijk',title:'Resume test',artist:'Test artist',album:{title:'Test album'},
  duration_seconds:60,cover_link:'/assets/hero.png'};
const audio=Buffer.alloc(44+8000*song.duration_seconds,128);
audio.write('RIFF');
audio.writeUInt32LE(audio.length-8,4);
audio.write('WAVEfmt ',8);
audio.writeUInt32LE(16,16);
audio.writeUInt16LE(1,20);
audio.writeUInt16LE(1,22);
audio.writeUInt32LE(8000,24);
audio.writeUInt32LE(8000,28);
audio.writeUInt16LE(1,32);
audio.writeUInt16LE(8,34);
audio.write('data',36);
audio.writeUInt32LE(audio.length-44,40);

try {
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(8000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  let user={id:1,name:'Listener'},offline=false,resolves=0;
  await page.addInitScript(()=>{
    const session=navigator.mediaSession;
    const setPosition=session.setPositionState.bind(session);
    session.setPositionState=value=>{setPosition(value);window.position=value?.position;};
    const play=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(){window.player=this;return play.call(this);};
  });
  await page.route('**/api/v1/**',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith('/auth/me')){
      if(offline)return route.fulfill({status:503,json:{}});
      return route.fulfill(user ? {json:{user,csrf_token:'test'}} : {status:401,json:{}});
    }
    if(path.endsWith('/search'))return route.fulfill({json:{items:[song],page:1,has_more:false}});
    if(path.endsWith('/resolve'))return route.fulfill({json:{audio_path:`/api/v1/audio/relay_${++resolves}`,duration_seconds:60}});
    if(path.includes('/audio/')){
      const start=Number(/^bytes=(\d+)-/.exec(route.request().headers().range || '')?.[1] || 0);
      return route.fulfill({status:206,contentType:'audio/wav',body:audio.subarray(start),
        headers:{'Content-Range':`bytes ${start}-${audio.length-1}/${audio.length}`}});
    }
    if(path.endsWith('/listening'))return route.fulfill({json:{history:{},on_repeat:[]}});
    return route.fulfill({json:{items:[],has_more:false}});
  });
  const play=page.locator('.player .main-play');
  const search=async()=>{
    await page.locator('#quick-search-input').fill(song.title);
    await page.locator('#quick-search-input').press('Enter');
    await page.locator('#quick-search-results .quick-search-play').click();
    await page.waitForFunction(()=>navigator.mediaSession.playbackState==='playing');
  };
  const pausedAt=async seconds=>{
    await page.waitForFunction(value=>navigator.mediaSession.playbackState==='paused' &&
      window.position===value && document.querySelector('#progress').valueAsNumber===value,seconds);
    assert.equal(await page.locator('#player-title').textContent(),song.title);
    assert.equal(await page.evaluate(()=>navigator.mediaSession.metadata.album),song.album.title);
  };
  await page.goto(origin);
  await search();
  await page.evaluate(()=>window.player.pause());
  await page.waitForFunction(()=>navigator.mediaSession.playbackState==='paused');
  await page.locator('#progress').fill('23.5');
  await pausedAt(23.5);
  offline=true;
  const check=page.waitForResponse('**/auth/me');
  await page.evaluate(()=>{
    navigator.mediaSession.metadata=null;
    window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
  });
  await check;
  await pausedAt(23.5);
  offline=false;
  await page.clock.setFixedTime(new Date(Date.now()+2*3600_000));
  await play.click();
  await page.waitForFunction(()=>window.player.currentTime>23.5 && !window.player.paused);
  assert.equal(resolves,2);
  await play.click();
  await page.locator('#progress').fill('37.5');
  await page.reload();
  await pausedAt(37.5);
  assert.equal(resolves,2);
  assert.equal(await page.evaluate(()=>window.player),undefined);
  assert.doesNotMatch(await page.evaluate(()=>JSON.stringify(localStorage)),/relay_|csrf_token/);
  await play.click();
  await page.waitForFunction(()=>window.player?.currentTime>37.5 && !window.player.paused);
  assert.equal(resolves,3);
  await play.click();
  const position=await page.evaluate(()=>window.position);
  assert.ok(position>37.5);
  // A cold start must wait for account verification without destroying the snapshot.
  offline=true;
  await page.reload();
  await page.waitForFunction(()=>document.querySelector('#account-status')?.textContent);
  assert.equal(await page.locator('#player-title').textContent(),'No track selected');
  offline=false;
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.waitForFunction(value=>window.position===value,position);
  assert.equal(resolves,3);
  user=null;
  await page.reload();
  await page.waitForFunction(()=>!localStorage.getItem('openmusic:playback:v1'));
  assert.equal(await page.locator('#player-title').textContent(),'No track selected');
  await search();
  await play.click();
  await page.locator('#progress').fill('12');
  await page.reload();
  await pausedAt(12);
  assert.deepEqual(errors,[]);
  console.log('Long pause, failed session probe, relay renewal, account isolation and guest resume passed.');
} finally {
  await browser.close();
}
