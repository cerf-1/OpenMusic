// Run against npm start or the backend. API and media are controlled by this test.
import assert from 'node:assert/strict';
import { discoverySeeds, rankListening, recordListening } from '../dist/recommendations.js';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || '/usr/bin/google-chrome',headless:true});
const origin=process.env.UI_TEST_ORIGIN || 'http://127.0.0.1:4173';
const track=(id,title,artist)=>({video_id:id.padEnd(11,'0'),title,artist,duration_seconds:180,cover_link:'/assets/hero.png'});
const a=track('A','Track A','Artist A');
const b=track('B','Track B','Artist B');
const manual=track('M','Manual Track','Manual Artist');
const old=track('O','Old Recommendation','Old Artist');
const found=track('F','Confirmed Track','Found Artist');
const r1=track('R1','Similar One','Similar Artist');
const r2=track('R2','Similar Two','Similar Artist');
const r3=track('R3','Similar Three','Other Artist');
const r4=track('R4','Similar Four','Other Artist');
const x1=track('X1','Extended One','Extended Artist');
const x2=track('X2','Extended Two','Extended Artist');
const x3=track('X3','Extended Three','Another Artist');
const x4=track('X4','Extended Four','Another Artist');
const last=track('Z','Fallback Song','Fallback Artist');
const similarId='UC'+'a'.repeat(22);
const sameArtist={...r1,artist_credits:[{name:r1.artist,browse_id:similarId}],album:{id:'MPREb_test',title:'A Release'}};
const release={...sameArtist.album,cover_link:r1.cover_link,artist_credits:sameArtist.artist_credits,tracks:[sameArtist,r2]};

async function scenario(run, {recommend, discover, user=null, likes=[]}) {
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(6000);
  const calls=[],discoveryCalls=[],errors=[];
  const account={user,likes,homeAge:0};
  const homeCache=new Map();
  let markHomeSaved;
  const firstHomeSave=new Promise(resolve=>{markHomeSaved=resolve;});
  const listening=new Map();
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('https://fonts.googleapis.com/**',route=>route.fulfill({contentType:'text/css',body:''}));
  await page.addInitScript(()=>{
    let offset=0;
    const now=performance.now.bind(performance);
    performance.now=()=>now()+offset;
    window.Audio=class extends EventTarget {
      constructor(){super();this.paused=true;this.currentTime=0;this.ended=false;window.testAudio=this;}
      set src(value){this.source=value;this.currentTime=0;}
      get src(){return this.source;}
      async play(){this.ended=false;this.paused=false;this.dispatchEvent(new Event('playing'));}
      pause(){this.paused=true;this.dispatchEvent(new Event('pause'));}
      load(){}
      advance(seconds){this.currentTime+=seconds;offset+=seconds*1000;}
      finish(){this.ended=true;this.paused=true;this.dispatchEvent(new Event('ended'));}
    };
  });
  await page.route('**/api/v1/**',async route=>{
    const request=route.request(), path=new URL(request.url()).pathname;
    if(path.endsWith('/auth/me'))return route.fulfill(account.user
      ? {json:{user:account.user,csrf_token:'test'}} : {status:401,json:{}});
    if(path.endsWith('/auth/logout')){account.user=null;return route.fulfill({status:204});}
    if(path.endsWith('/playlists'))return route.fulfill({json:{items:[
      {id:'eafc1000-403b-400a-8bae-97f38b32ac23',name:'My Mix',tracks:[manual,a]}
    ]}});
    if(path.endsWith('/listening/home')){
      assert.equal(request.headers()['x-csrf-token'],'test');
      if(request.method()==='PUT'){
        homeCache.set(account.user.id,request.postDataJSON());
        account.homeAge=0;
        markHomeSaved();
        return route.fulfill({status:204});
      }
      const snapshot=homeCache.get(account.user.id);
      return route.fulfill({contentType:'application/json',body:JSON.stringify(snapshot
        ? {snapshot,age_ms:account.homeAge} : null)});
    }
    if(path.endsWith('/listening')){
      await account.homeInputs;
      let history=listening.get(account.user.id) || {};
      if(request.method()==='POST'){
        assert.equal(request.headers()['x-csrf-token'],'test');
        history=recordListening(history,request.postDataJSON().track);
        listening.set(account.user.id,history);
      }
      return route.fulfill({json:{history,on_repeat:rankListening(history)
        .filter(entry=>entry.listens>=2).map(entry=>entry.track)}});
    }
    if(path.endsWith('/follows'))return route.fulfill({json:{items:[],has_more:false}});
    if(path.endsWith('/likes')){
      await account.homeInputs;
      return route.fulfill({json:{items:account.likes,has_more:false}});
    }
    if(path.includes('/likes/track/youtube/')){
      const id=path.split('/').at(-1);
      assert.equal(request.headers()['x-csrf-token'],'test');
      account.likes.unshift({...request.postDataJSON(),source:'youtube',source_id:id});
      return route.fulfill({json:{saved:true}});
    }
    if(path.endsWith('/search'))return route.fulfill({json:{items:[a,b,manual,sameArtist],page:1,has_more:false}});
    if(path.endsWith('/resolve')){
      const {video_id}=request.postDataJSON();
      return route.fulfill({json:{stream_url:`${origin}/audio/${video_id}`,duration_seconds:180}});
    }
    if(path.endsWith('/artist/catalog'))return route.fulfill({json:{tracks:[sameArtist],albums:[]}});
    if(path.endsWith('/artist'))return route.fulfill({json:{name:r1.artist,header_image:'/assets/hero.png'}});
    if(path.endsWith('/recommendations')){
      const payload=request.postDataJSON();
      calls.push(payload);
      const items=await recommend(payload);
      await route.fulfill(items===null ? {status:504,json:{}} : {json:{items}}).catch(()=>{});
      return;
    }
    if(path.endsWith('/discovery')){
      const {artists,album_ids}=request.postDataJSON();
      discoveryCalls.push({artists,album_ids});
      if(discover){
        const json=await discover({artists,album_ids});
        await route.fulfill({json}).catch(()=>{});
        return;
      }
      const profiles=artists.filter(artist=>artist.name===r1.artist)
        .map(artist=>({...artist,browse_id:similarId,header_image:'/assets/cover-night.jpg'}));
      return route.fulfill({json:{artists:profiles,albums:album_ids.includes(release.id)?[release]:[]}});
    }
    return route.abort();
  });
  const nav=view=>page.locator(`.nav-item[data-view="${view}"]`).click();
  const quickPlay=async song=>{
    const input=page.locator('#quick-search-input');
    await input.fill('Tracks');
    await input.press('Enter');
    await page.locator('#quick-search-results').getByRole('button',{name:song.title,exact:true}).click();
  };
  const nowPlaying=song=>page.waitForFunction(title=>
    document.querySelector('#player-title').textContent===title && document.body.classList.contains('is-playing'),song.title);
  const stopped=()=>page.waitForFunction(()=>!document.body.classList.contains('is-playing'));
  const media=(action,seconds)=>page.evaluate(([action,seconds])=>window.testAudio[action](seconds),[action,seconds]);
  const queue=()=>page.locator('.queue-panel .track-title').allTextContents();
  const repeat=()=>page.locator('#home-repeat .track-title').allTextContents();
  const openQueue=()=>page.locator('.player .queue-button').click();
  const close=()=>page.keyboard.press('Escape');
  const repeatButton=()=>page.locator('.player [data-action=repeat]').click();
  const next=()=>page.locator('.player [data-action=next]').click();
  const waitQueue=(...songs)=>page.waitForFunction(titles=>JSON.stringify(
    [...document.querySelectorAll('.queue-panel .track-title')].map(el=>el.textContent)
  )===JSON.stringify(titles),songs.map(song=>song.title));
  try {
    await page.goto(origin);
    await run({page,account,calls,discoveryCalls,firstHomeSave,nav,quickPlay,nowPlaying,stopped,media,queue,repeat,openQueue,close,repeatButton,next,waitQueue});
    assert.deepEqual(errors,[]);
  } finally {
    await page.close();
  }
}
const seed=(song,expanded=false)=>({video_id:song.video_id,...(expanded?{expanded}:{})});
const homeSaved=page=>page.waitForResponse(response=>response.url().endsWith('/listening/home')
  && response.request().method()==='PUT' && response.status()===204);

try {
  const newRelease={id:'MPREb_new',title:'New Release',cover_link:x1.cover_link,tracks:[x1]};
  const newTrack={...x1,album:{id:newRelease.id,title:newRelease.title}};
  let releaseTracks,releaseDiscovery;
  const delayedTracks=new Promise(resolve=>{releaseTracks=resolve;});
  const delayedDiscovery=new Promise(resolve=>{releaseDiscovery=resolve;});
  await scenario(async ({page,account,calls,discoveryCalls,firstHomeSave,quickPlay,nowPlaying,close})=>{
    const snapshot=()=>page.locator('#home-radio').evaluate(home=>[
      [...home.querySelectorAll('#home-tracks .track-title')].map(el=>el.textContent),
      [...home.querySelectorAll('.artist-card strong')].map(el=>el.textContent),
      [...home.querySelectorAll('.album-name')].map(el=>el.textContent)
    ]);
    await page.getByRole('button',{name:release.title,exact:true}).waitFor();
    const previous=[[r1.title],[r1.artist],[release.title]];
    assert.deepEqual(await snapshot(),previous);
    assert.equal(await page.locator('#home-tracks').getByRole('button',{name:'See all'}).count(),0);
    await firstHomeSave;
    let releaseInputs;
    account.homeInputs=new Promise(resolve=>{releaseInputs=resolve;});
    await page.reload();
    await page.getByRole('button',{name:release.title,exact:true}).waitFor();
    assert.deepEqual(await snapshot(),previous);
    assert.deepEqual(calls,[seed(b,true)]);
    assert.equal(discoveryCalls.length,1);
    assert.equal(await page.evaluate(()=>Object.keys(localStorage)
      .some(key=>key.startsWith('openmusic-home-recommendations:v1:account-'))),false);
    assert.equal(await page.locator('#home-radio [role=status]').count(),0);
    releaseInputs();
    await page.getByRole('button',{name:release.title,exact:true}).click();
    await page.getByRole('dialog').getByRole('button',{name:r2.title,exact:true}).waitFor();
    assert.equal(discoveryCalls.length,1);
    await close();
    await quickPlay(a);
    await nowPlaying(a);
    const tracksRequested=page.waitForRequest(request=>request.url().endsWith('/recommendations')
      && request.postDataJSON().expanded && request.postDataJSON().video_id===a.video_id);
    await page.locator('.player [data-action=like-current]').click();
    await tracksRequested;
    assert.deepEqual(await snapshot(),previous);

    const discoveryRequested=page.waitForRequest(request=>request.url().endsWith('/discovery')
      && request.postDataJSON().album_ids.includes(newRelease.id));
    releaseTracks();
    await discoveryRequested;
    assert.deepEqual(await snapshot(),previous);
    assert.equal(await page.locator('#home-radio [role=status]').count(),0);

    releaseDiscovery();
    await page.getByRole('button',{name:newRelease.title,exact:true}).waitFor();
    assert.deepEqual(await snapshot(),[[x1.title,r1.title],[x1.artist,r1.artist],[newRelease.title,release.title]]);
  },{
    user:{id:3,name:'Returning Listener'},
    likes:[{...b,source:'youtube',source_id:b.video_id}],
    recommend:async ({video_id,expanded})=>{
      if(video_id===b.video_id)return [sameArtist];
      if(!expanded)return [];
      await delayedTracks;
      return [newTrack];
    },
    discover:async ({artists,album_ids})=>{
      if(album_ids.includes(newRelease.id))await delayedDiscovery;
      return {artists,albums:album_ids.map(id=>id===release.id?release:newRelease)};
    }
  });

  let releaseExpiredTracks,releaseExpiredDiscovery;
  const expiredTracks=new Promise(resolve=>{releaseExpiredTracks=resolve;});
  const expiredDiscovery=new Promise(resolve=>{releaseExpiredDiscovery=resolve;});
  let refreshed=false, failDiscovery=true;
  await scenario(async ({page,account,calls,firstHomeSave})=>{
    const previous=page.getByRole('button',{name:release.title,exact:true});
    const next=page.getByRole('button',{name:newRelease.title,exact:true});
    const statuses=page.locator('#home-radio [role=status]');
    await previous.waitFor();
    await firstHomeSave;
    assert.deepEqual(calls,[seed(b,true)]);

    refreshed=true;
    account.homeAge=15*60_000+1;
    const refreshing=page.waitForRequest('**/api/v1/recommendations');
    await page.reload();
    await refreshing;
    await previous.waitFor();
    assert.equal(await statuses.count(),0);
    assert.equal(await page.locator('#home-tracks .track-title').textContent(),r1.title);
    assert.equal(await page.locator('.artist-card strong').textContent(),r1.artist);

    const discovery=page.waitForRequest('**/api/v1/discovery');
    releaseExpiredTracks();
    await discovery;
    assert.equal(await previous.isVisible(),true);
    assert.equal(await next.count(),0);
    assert.equal(await statuses.count(),0);

    const unavailable=page.waitForResponse('**/api/v1/discovery');
    releaseExpiredDiscovery();
    await unavailable;
    assert.equal(await previous.isVisible(),true);
    assert.equal(await next.count(),0);
    failDiscovery=false;
    const saved=homeSaved(page);
    await page.reload();
    await next.waitFor();
    await saved;
    assert.equal(await previous.count(),0);
    assert.deepEqual(await page.locator('#home-tracks .track-title').allTextContents(),[x1.title]);
    assert.deepEqual(await page.locator('.artist-card strong').allTextContents(),[x1.artist]);
    assert.deepEqual(calls,[seed(b,true),seed(b,true),seed(b,true)]);
    await page.reload();
    await next.waitFor();
    assert.deepEqual(calls,[seed(b,true),seed(b,true),seed(b,true)]);
  },{
    user:{id:5,name:'Listener with expired recommendations'},
    likes:[{...b,source:'youtube',source_id:b.video_id}],
    recommend:async ()=>{
      if(!refreshed)return [sameArtist];
      await expiredTracks;
      return [newTrack];
    },
    discover:async ({artists,album_ids})=>{
      if(album_ids.includes(release.id))return {artists,albums:[release]};
      await expiredDiscovery;
      return failDiscovery ? {artists:[],albums:[],ok:false} : {artists,albums:[newRelease]};
    }
  });

  const rotatingLikes=[a,b,manual,found].map(song=>({...song,source:'youtube',source_id:song.video_id}));
  await scenario(async ({page,calls,discoveryCalls,firstHomeSave})=>{
    const album=page.getByRole('button',{name:release.title,exact:true});
    await album.waitFor();
    const day=await page.evaluate(()=>Math.floor(Date.now()/86400000));
    const seedsForDay=n=>discoverySeeds(rotatingLikes,n).map(song=>seed(song,true));
    const before=seedsForDay(day);
    assert.deepEqual(calls,before);
    await firstHomeSave;
    await page.reload();
    await album.waitFor();
    assert.deepEqual(calls,before);
    assert.equal(discoveryCalls.length,1);

    await page.clock.setFixedTime(new Date((day+1)*86400000+3600000));
    const refreshed=page.waitForResponse(response=>response.url().endsWith('/discovery'));
    await page.reload();
    await album.waitFor();
    await refreshed;
    assert.deepEqual(calls.slice(before.length),seedsForDay(day+1));
  },{user:{id:4,name:'Listener'},likes:rotatingLikes,recommend:()=>[sameArtist]});

  await scenario(async ({page,calls,discoveryCalls,quickPlay,nowPlaying,stopped,media})=>{
    await quickPlay(b);
    await nowPlaying(b);
    await media('advance',65);
    await media('finish');
    await stopped();
    const album=page.getByRole('button',{name:release.title,exact:true});
    await album.waitFor();
    const before=calls.slice();
    assert(before.some(call=>call.video_id===b.video_id && call.expanded));
    await page.reload();
    await album.waitFor();
    assert.deepEqual(calls,before);
    assert.equal(discoveryCalls.length,1);
  },{recommend:({expanded})=>expanded?[sameArtist]:[]});

  await scenario(async ({page,calls,quickPlay,nowPlaying,stopped,media,openQueue,close,waitQueue})=>{
    async function openSettings() {
      await page.locator('.sidebar [data-action="account-menu"]').click();
      await page.getByRole('menuitem',{name:'Settings'}).click();
    }

    await page.locator('#custom-playlists .collection-item').click();
    await page.locator('.modal .track-row').filter({hasText:manual.title}).locator('[data-action=track-menu]').click();
    await page.getByRole('button',{name:'Play next',exact:true}).click();
    await close();
    await quickPlay(b);
    await nowPlaying(b);
    await openQueue();
    await waitQueue(b,manual,r1);
    await close();

    await openSettings();
    const autoplay=page.getByRole('switch',{name:'Autoplay',exact:true});
    const effects=page.getByRole('switch',{name:'Player visual effects'});
    const playerVolume=page.locator('#volume');
    assert.equal(await page.locator('.settings-page').getByRole('slider').count(),0);
    await autoplay.uncheck();
    await effects.uncheck();
    await playerVolume.fill('0.32');
    await page.locator('.volume-button').click();
    assert.equal(await playerVolume.inputValue(),'0');
    assert.equal(await page.locator('.mini-art-wave').isVisible(),false);
    await page.locator('.fullscreen-button').click();
    await page.locator('.listening-room').waitFor();
    assert.equal(await page.locator('.cover-wave').isVisible(),false);
    assert.equal(await page.locator('.fullscreen-particle-layer').count(),0);
    await close();

    await openQueue();
    await waitQueue(b,manual);
    await media('finish');
    await nowPlaying(manual);
    const requestCount=calls.length;
    await media('finish');
    await stopped();
    await waitQueue(manual);
    assert.equal(calls.length,requestCount);

    await page.reload();
    assert.equal(await autoplay.isChecked(),false);
    assert.equal(await effects.isChecked(),false);
    assert.equal(await playerVolume.inputValue(),'0');
    await page.locator('.volume-button').click();
    assert.equal(await playerVolume.inputValue(),'0.32');
    await autoplay.check();
    await effects.check();
    await page.locator('.mini-art-wave').waitFor({state:'visible'});
  },{user:{id:42,name:'Settings Listener'},recommend:()=>[r1]});

  let sendA,sendB;
  const pendingA=new Promise(resolve=>{sendA=resolve;});
  const pendingB=new Promise(resolve=>{sendB=resolve;});
  await scenario(async ({page,calls,quickPlay,nowPlaying,stopped,media,openQueue,close,waitQueue,repeatButton})=>{
    await page.locator('#custom-playlists .collection-item').click();
    await page.locator('.modal .track-row').filter({hasText:manual.title}).locator('[data-action=track-menu]').click();
    await page.locator('[data-action=queue-track]').click();
    await close();
    await quickPlay(a);
    await nowPlaying(a);
    await quickPlay(b);
    await nowPlaying(b);
    await openQueue();
    await waitQueue(b,manual);
    await media('finish');
    await nowPlaying(manual);
    sendB();
    await waitQueue(manual,r1,r2,r3);
    sendA();
    await close();
    await media('finish');
    await nowPlaying(r1);
    await page.locator('.main-play').click();
    await stopped();
    await page.locator('.main-play').click();
    await nowPlaying(r1);
    await repeatButton();
    await media('finish');
    await nowPlaying(r1);
    await repeatButton();
    assert.deepEqual(calls,[seed(a),seed(b)]);
    for(const song of [r2,r3,r4]){
      await media('finish');
      await nowPlaying(song);
    }
    assert.deepEqual(calls,[seed(a),seed(b),seed(r1)]);
    await media('finish');
    await nowPlaying(last);
    assert.deepEqual(calls,[seed(a),seed(b),seed(r1),seed(r1,true)]);
    const failed=page.waitForResponse(response=>response.url().endsWith('/recommendations')&&response.status()===504);
    await quickPlay(manual);
    await failed;
    await nowPlaying(manual);
    await media('finish');
    await stopped();
    assert.deepEqual(calls,[seed(a),seed(b),seed(r1),seed(r1,true),seed(manual)]);
  },{user:{id:1,name:'Listener'},recommend:async ({video_id,expanded})=>{
    if(video_id===a.video_id){await pendingA;return [old];}
    if(video_id===b.video_id){await pendingB;return [r1,r2,r3];}
    if(video_id===r1.video_id)return expanded ? [r1,r2,r4,last] : [r1,r2,r4];
    return null;
  }});

  await scenario(async ({page,calls,nav,quickPlay,nowPlaying,media,openQueue,close,waitQueue,next})=>{
    await page.getByRole('button',{name:'Listener',exact:true}).waitFor();
    await quickPlay(b);
    await nowPlaying(b);
    await nav('library');
    await openQueue();
    await waitQueue(b,found,r1,r2,r3,r4);
    await close();
    await media('finish');
    await nowPlaying(found);
    await page.locator('.player [data-action=like-current]').click();
    await page.waitForFunction(()=>document.querySelector('#liked-count').textContent==='1 track');
    await media('finish');
    await nowPlaying(r1);
    for(const song of [r2,r3,x1]){
      await next();
      await nowPlaying(song);
    }
    await openQueue();
    await waitQueue(x1,x3,x2,x4);
    await close();
    await next();
    await nowPlaying(x3);
    await next();
    await nowPlaying(x2);
    await next();
    await nowPlaying(last);
    assert.deepEqual(calls,[seed(b),seed(b,true),seed(found)]);
  },{user:{id:1,name:'Listener'},recommend:({video_id,expanded})=>{
    if(video_id===b.video_id)return expanded ? [r1,r4,x1,x2,x3,x4] : [found,r1,r2,r3,r4];
    return video_id===found.video_id ? [x1,last] : [];
  }});

  const moreTracks=Array.from({length:18},(_,i)=>track(`Extra${String(i).padStart(2,'0')}`,`Extra Song ${i}`,b.artist));
  await scenario(async ({page,account,calls,quickPlay,nowPlaying,stopped,media,repeat,openQueue,close,queue,next})=>{
    assert.deepEqual(await repeat(),[]);
    await quickPlay(a);
    await nowPlaying(a);
    await page.locator('#progress').evaluate(el=>{el.value=170;el.dispatchEvent(new Event('input',{bubbles:true}));});
    await media('finish');
    await stopped();
    for(let play=0;play<2;play++){
      await quickPlay(a);
      await nowPlaying(a);
      const saved=page.waitForResponse(response=>response.url().endsWith('/listening')
        && response.request().method()==='POST');
      await media('advance',65);
      await media('finish');
      await stopped();
      await saved;
      if(play===1)await page.locator('#home-repeat .track-title').waitFor();
      assert.deepEqual(await repeat(),play===0?[]:[a.title]);
    }
    await page.evaluate(()=>localStorage.clear());
    await page.reload();
    await page.locator('#home-repeat .track-title').waitFor();
    assert.deepEqual(await repeat(),[a.title]);
    await openQueue();
    assert.deepEqual(await queue(),[]);
    await close();
    account.user={id:2,name:'Second listener'};
    account.likes=[{...b,source:'youtube',source_id:b.video_id}];
    await page.reload();
    await page.getByRole('heading',{name:'Made for you'}).waitFor();
    assert.deepEqual(await repeat(),[]);
    assert.deepEqual(await page.locator('#home-radio h2').allTextContents(),[
      'On repeat','For you','Artists to explore','Made for you'
    ]);
    const recommended=page.locator('#home-tracks');
    const recommendedTracks=[r1,r2,...moreTracks.slice(0,14)].map(song=>song.title);
    assert.deepEqual(await recommended.locator('.track-title').allTextContents(),
      recommendedTracks.slice(0,6));
    assert.deepEqual(await page.locator('.artist-card strong').allTextContents(),[r1.artist]);
    await openQueue();
    assert.deepEqual(await queue(),[]);
    await close();
    const seeAll=recommended.getByRole('button',{name:'See all',exact:true});
    await seeAll.click();
    const allRecommendations=page.getByRole('dialog',{name:'For you',exact:true});
    assert.deepEqual(await allRecommendations.locator('.track-title').allTextContents(),recommendedTracks);
    await allRecommendations.getByRole('button',{name:r2.title,exact:true}).click();
    await nowPlaying(r2);
    await allRecommendations.getByRole('button',{name:'Close',exact:true}).click();
    await allRecommendations.waitFor({state:'hidden'});
    assert.equal(await seeAll.evaluate(button=>button===document.activeElement),true);
    await page.locator('.artist-card').getByText(r1.artist).click();
    await page.getByRole('heading',{name:r1.artist}).waitFor();
    await page.locator('#artist-track-list').getByText(r1.title,{exact:true}).waitFor();
    const artisticSeed=page.waitForRequest(request=>request.url().endsWith('/recommendations')
      && request.postDataJSON().video_id===r1.video_id);
    await page.locator('[data-action=play-artist]').click();
    await artisticSeed;
    await nowPlaying(r1);
    await close();
    await page.getByRole('button',{name:'Second listener',exact:true}).click();
    await page.getByRole('menuitem',{name:'Log Out'}).click();
    await page.getByRole('button',{name:'Guest',exact:true}).waitFor();
    assert.deepEqual(await repeat(),[]);
    assert.equal(await page.locator('#custom-playlists .collection-item').count(),0);
    await quickPlay(manual);
    await nowPlaying(manual);
    assert(calls.some(call=>call.video_id===b.video_id && call.expanded===true));
  },{user:{id:1,name:'Listener'},recommend:({video_id,expanded})=>video_id===b.video_id
    ? [sameArtist,b,sameArtist,{...r2,artist:b.artist},...moreTracks].slice(0,expanded?36:12) : []});
  console.log('Recommendations browser regression passed.');
} finally {
  await browser.close();
}
