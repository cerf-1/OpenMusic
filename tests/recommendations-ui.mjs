// Run against npm start or the backend. API and media are controlled by this test.
import assert from 'node:assert/strict';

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
const vibeLikes=[a,b,manual,found];
const similarId='UC'+'a'.repeat(22);
const sameArtist={...r1,artist_credits:[{name:r1.artist,browse_id:similarId}],album:{id:'MPREb_test',title:'A Release'}};
const release={...sameArtist.album,cover_link:r1.cover_link,artist_credits:sameArtist.artist_credits,tracks:[sameArtist,r2]};

async function scenario(run, {recommend, user=null, likes=[], genres={}, genreTracks={}, touch=false, analysed=false}) {
  const page=await browser.newPage({viewport:touch?{width:390,height:844}:{width:1440,height:900},hasTouch:touch,isMobile:touch});
  page.setDefaultTimeout(6000);
  const calls=[],errors=[];
  const account={user,likes};
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(({a,manual,analysed})=>{
    if(!localStorage.getItem('openmusic-playlists')){
      localStorage.setItem('openmusic-playlists',JSON.stringify([{name:'My Mix',tracks:[manual,a]}]));
    }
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
    if(analysed){
      window.AudioContext=class {
        sampleRate=48000;
        createMediaElementSource(){return {connect(){}};}
        createAnalyser(){
          return {
            context:this,frequencyBinCount:512,connect(){},
            getFloatTimeDomainData(samples){samples.fill(.2);},
            getFloatFrequencyData(samples){samples.fill(-18);}
          };
        }
      };
    }
  },{a,manual,analysed});
  await page.route('**/api/v1/**',async route=>{
    const request=route.request(), path=new URL(request.url()).pathname;
    if(path.endsWith('/auth/me'))return route.fulfill(account.user
      ? {json:{user:account.user,csrf_token:'test'}} : {status:401,json:{}});
    if(path.endsWith('/auth/logout')){account.user=null;return route.fulfill({status:204});}
    if(path.endsWith('/likes'))return route.fulfill({json:{items:account.likes,has_more:false}});
    if(path.includes('/likes/track/youtube/')){
      const id=path.split('/').at(-1);
      assert.equal(request.headers()['x-csrf-token'],'test');
      account.likes.unshift({...request.postDataJSON(),source:'youtube',source_id:id});
      return route.fulfill({json:{saved:true}});
    }
    if(path.endsWith('/search'))return route.fulfill({json:{items:[a,b,manual,sameArtist],page:1,has_more:false}});
    if(path.endsWith('/resolve')){
      const {video_id}=request.postDataJSON();
      return route.fulfill({json:{stream_url:`${origin}/audio/${video_id}`,duration_seconds:180,
        ...(analysed ? {audio_path:`/api/v1/audio/${video_id}`} : {})}});
    }
    if(path.endsWith('/artist'))return route.fulfill({json:{name:r1.artist,header_image:'/assets/hero.png'}});
    if(path.endsWith('/vibe/genres')){
      const {artists}=request.postDataJSON();
      return route.fulfill({json:{genres:Object.fromEntries(artists.map(name=>[name,genres[name] || null]))}});
    }
    if(path.endsWith('/vibe/radio')){
      const {genre}=request.postDataJSON();
      return route.fulfill({json:{items:genreTracks[genre] || []}});
    }
    if(path.endsWith('/recommendations')){
      const payload=request.postDataJSON();
      calls.push(payload);
      const items=await recommend(payload);
      await route.fulfill(items===null ? {status:504,json:{}} : {json:{items}}).catch(()=>{});
      return;
    }
    if(path.endsWith('/discovery')){
      const {artists,album_ids}=request.postDataJSON();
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
    await page.getByRole('button',{name:`Play ${song.title} by ${song.artist}`,exact:true}).click();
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
    await run({page,account,calls,nav,quickPlay,nowPlaying,stopped,media,queue,repeat,openQueue,close,repeatButton,next,waitQueue});
    assert.deepEqual(errors,[]);
  } finally {
    await page.close();
  }
}
const seed=(song,expanded=false)=>({video_id:song.video_id,...(expanded?{expanded}:{})});

try {
  let sendA,sendB;
  const pendingA=new Promise(resolve=>{sendA=resolve;});
  const pendingB=new Promise(resolve=>{sendB=resolve;});
  await scenario(async ({page,calls,quickPlay,nowPlaying,stopped,media,openQueue,close,waitQueue,repeatButton})=>{
    await page.locator('#custom-playlists .collection-item').click();
    await page.locator('.modal .track-row').filter({hasText:manual.title}).locator('[data-action=track-menu]').click();
    await page.locator('[data-action=queue-track]').click();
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
  },{recommend:async ({video_id,expanded})=>{
    if(video_id===a.video_id){await pendingA;return [old];}
    if(video_id===b.video_id){await pendingB;return [r1,r2,r3];}
    if(video_id===r1.video_id)return expanded ? [r1,r2,r4,last] : [r1,r2,r4];
    return null;
  }});

  await scenario(async ({page,calls,nav,quickPlay,nowPlaying,media,openQueue,close,waitQueue,next})=>{
    await page.getByRole('button',{name:'Listener',exact:true}).waitFor();
    await nav('library');
    await quickPlay(b);
    await nowPlaying(b);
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

  const moreTracks=Array.from({length:8},(_,i)=>track(`Extra${i}`,`Extra Song ${i}`,b.artist));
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
      await media('advance',65);
      await media('finish');
      await stopped();
      assert.deepEqual(await repeat(),play===0?[]:[a.title]);
    }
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
    assert.deepEqual(await recommended.locator('.track-title').allTextContents(),
      [r1,r2,...moreTracks.slice(0,6)].map(song=>song.title));
    assert.deepEqual(await page.locator('.artist-card strong').allTextContents(),[r1.artist]);
    await openQueue();
    assert.deepEqual(await queue(),[]);
    await close();
    await recommended.getByRole('button',{name:r2.title,exact:true}).click();
    await nowPlaying(r2);
    await page.locator('.artist-card').getByText(r1.artist).click();
    await page.getByRole('heading',{name:r1.artist}).waitFor();
    const artisticSeed=page.waitForRequest(request=>request.url().endsWith('/recommendations')
      && request.postDataJSON().video_id===r1.video_id);
    await page.locator('[data-action=play-artist]').click();
    await artisticSeed;
    await nowPlaying(r1);
    await close();
    await page.getByRole('button',{name:'Second listener',exact:true}).click();
    await page.getByRole('button',{name:'Sign out'}).click();
    await page.getByRole('button',{name:'Guest',exact:true}).waitFor();
    await page.locator('#home-repeat .track-title').waitFor();
    assert.deepEqual(await repeat(),[a.title]);
    await quickPlay(manual);
    await nowPlaying(manual);
    const fallback=page.waitForRequest(request=>request.url().endsWith('/recommendations')
      && request.postDataJSON().video_id===a.video_id);
    await next();
    await fallback;
    assert(calls.some(call=>call.video_id===b.video_id));
  },{recommend:({video_id})=>video_id===b.video_id ? [sameArtist,b,sameArtist,{...r2,artist:b.artist},...moreTracks] : []});
  await scenario(async ({page,calls,nav,nowPlaying,openQueue,close,waitQueue})=>{
    await nav('my-vibe');
    const station=name=>page.getByRole('button',{name,exact:true});
    const centered=name=>page.waitForFunction(name=>document.querySelector('.vibe-sector[tabindex="0"]')
      ?.getAttribute('aria-label')===name,name);
    await centered('Rock');
    const labels=await page.locator('.vibe-sector:not(:disabled)').evaluateAll(items=>
      [...new Set(items.map(item=>item.getAttribute('aria-label')))]);
    assert.deepEqual(labels,['Rock','Jazz','Electronic','Pop',...vibeLikes.map(song=>`Similar to ${song.artist}`)]);
    assert.equal(await station('Previous vibe').count(),0);
    assert.equal(await station('Next vibe').count(),0);

    const layout=await page.locator('.my-vibe').evaluate(section=>{
      const bounds=selector=>document.querySelector(selector).getBoundingClientRect();
      const wheel=bounds('.vibe-window'), disc=bounds('.vibe-disc'), cover=bounds('.vibe-cover');
      const player=bounds('.player'), shell=section.getBoundingClientRect();
      const reel=getComputedStyle(document.querySelector('.vibe-reel'));
      return {visible:wheel.height / disc.height, diameter:disc.width, fog:reel.maskImage, coverBottom:cover.bottom, wheelTop:wheel.top,
        wheelBottom:wheel.bottom, playerTop:player.top, discCenter:disc.left+disc.width/2,
        shellCenter:shell.left+shell.width/2};
    });
    assert(layout.diameter >= 1240);
    assert(layout.visible > .08 && layout.visible < .2);
    assert.match(layout.fog,/linear-gradient.*linear-gradient/);
    assert(layout.coverBottom < layout.wheelTop);
    assert(layout.wheelBottom <= layout.playerTop + 1, JSON.stringify(layout));
    assert(Math.abs(layout.discCenter-layout.shellCenter)<1);
    const miniWave=page.locator('.mini-art-wave');
    const vibeWave=page.locator('.vibe-cover-wave');
    const activeWave=selector=>page.waitForFunction(selector=>
      Number(document.querySelector(selector)?.dataset.level)>.25,selector);
    assert.equal(await miniWave.isVisible(),false);
    assert(await vibeWave.evaluate(canvas=>{
      const cover=canvas.nextElementSibling.getBoundingClientRect();
      const bounds=canvas.getBoundingClientRect();
      const wheel=document.querySelector('.vibe-window').getBoundingClientRect();
      return Math.abs(bounds.width / cover.width - 1.36)<.01 && bounds.bottom < wheel.top;
    }));

    const rock=await station('Rock').boundingBox();
    const x=rock.x+rock.width/2, y=rock.y+rock.height/2;
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x-170,y,{steps:10});
    await page.mouse.up();
    await centered('Jazz');
    assert.equal(await page.locator('#player-title').textContent(),'No track selected');
    await station('Jazz').focus();
    await page.keyboard.press('ArrowLeft');
    await centered('Rock');
    assert(await station('Rock').evaluate(button=>button===document.activeElement));

    await page.keyboard.press('ArrowLeft');
    await centered(`Similar to ${found.artist}`);
    for(const song of [manual,b,a]){
      await page.keyboard.press('ArrowLeft');
      await centered(`Similar to ${song.artist}`);
    }
    await page.keyboard.press('Enter');
    await nowPlaying(r1);
    await activeWave('.vibe-cover-wave');
    const waveStyle=selector=>page.locator(selector).evaluate(canvas=>{
      const cover=canvas.nextElementSibling;
      return {
        filter:getComputedStyle(canvas).filter,
        radius:getComputedStyle(cover).borderRadius,
        scale:(canvas.getBoundingClientRect().width / cover.clientWidth).toFixed(2)
      };
    });
    const vibeStyle=await waveStyle('.vibe-cover-wave');
    await page.locator('.mini-art-button').click();
    await activeWave('.listening-room .cover-wave');
    assert.deepEqual(await waveStyle('.listening-room .cover-wave'),vibeStyle);
    assert.equal(await vibeWave.isVisible(),false);
    await page.locator('.fullscreen-back').click();
    assert.equal(await vibeWave.isVisible(),true);
    await openQueue();
    await waitQueue(r1,r3,r2);
    await close();
    assert(calls.some(call=>call.video_id===a.video_id && call.expanded));

    await station(`Similar to ${a.artist}`).focus();
    for(const name of ['Pop','Electronic','Jazz','Rock']){
      await page.keyboard.press('ArrowLeft');
      await centered(name);
    }
    const toggle=station('Rock subgenres');
    await toggle.focus();
    await page.keyboard.press('Enter');
    const popRock=page.getByRole('group',{name:'Rock subgenres'}).getByRole('button',{name:'Pop Rock',exact:true});
    await popRock.waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    assert(await toggle.evaluate(button=>button===document.activeElement));
    await toggle.click();
    await popRock.click();
    await nowPlaying(x3);
    await page.waitForFunction(()=>document.querySelector('.vibe-cover').src.endsWith('/assets/cover-night.jpg'));
    await station('Rock').click();
    await nowPlaying(x1);
    await openQueue();
    await waitQueue(x1,x2);
    await close();
    await nav('home');
    await vibeWave.waitFor({state:'detached'});
    assert.equal(await miniWave.isVisible(),true);
    await activeWave('.mini-art-wave');
    await nav('my-vibe');
    await activeWave('.vibe-cover-wave');
    assert.equal(await miniWave.isVisible(),false);
  },{
    analysed:true,user:{id:3,name:'Vibe listener'},
    likes:[...vibeLikes,old,r4].map(song=>({...song,source:'youtube',source_id:song.video_id})),
    genres:{[a.artist]:'Hard Rock',[b.artist]:'Jazz',[manual.artist]:'Dance',[found.artist]:'Pop',
      [old.artist]:'Pop-Rock',[r4.artist]:'Progressive Gothic Metal'},
    genreTracks:{Rock:[x1,x2],'Pop Rock':[{...x3,cover_link:'/assets/cover-night.jpg'},x4]},
    recommend:({expanded})=>expanded?[a,r1,r2,r3]:[]
  });
  await scenario(async ({page,nowPlaying})=>{
    await page.locator('.mobile-nav [data-view="my-vibe"]').tap();
    const rock=page.getByRole('button',{name:'Rock',exact:true});
    await rock.waitFor();
    const {x,y,width,height}=await rock.boundingBox();
    const client=await page.context().newCDPSession(page);
    const swipe=async distance=>{
      const start={x:Math.round(x+width/2),y:Math.round(y+height/2)};
      await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[start]});
      for(let i=1;i<=5;i++){
        await page.waitForTimeout(16);
        await client.send('Input.dispatchTouchEvent',{type:'touchMove',
          touchPoints:[{x:start.x+distance*i/5,y:start.y}]});
      }
      await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    };
    await swipe(-120);
    await page.waitForFunction(()=>document.querySelector('.vibe-sector[tabindex="0"]')?.getAttribute('aria-label')==='Jazz');
    assert.equal(await page.locator('#player-title').textContent(),'No track selected');
    await swipe(120);
    // Chromium can suppress taps immediately after the synthetic touch gesture.
    await page.waitForTimeout(600);
    await page.getByRole('button',{name:'Rock subgenres'}).tap();
    await page.getByRole('button',{name:'Pop Rock',exact:true}).tap();
    await nowPlaying(x4);
    await page.waitForFunction(()=>Number(document.querySelector('.vibe-cover-wave')?.dataset.level)>.25);
    assert(await page.locator('.vibe-window').evaluate(wheel=>{
      const cover=document.querySelector('.vibe-cover-wave').getBoundingClientRect();
      const player=document.querySelector('.player').getBoundingClientRect();
      const {top,bottom}=wheel.getBoundingClientRect();
      return cover.height>0 && cover.bottom<top && bottom<=player.top+1 &&
        document.querySelector('.vibe-disc').offsetWidth>=700;
    }));
  },{
    analysed:true,touch:true,user:{id:4,name:'Touch listener'},recommend:()=>[],
    likes:[a,b].map(song=>({...song,source:'youtube',source_id:song.video_id})),
    genres:{[a.artist]:'Rock',[b.artist]:'Jazz'},genreTracks:{'Pop Rock':[x4]}
  });
  console.log('Recommendations browser regression passed.');
} finally {
  await browser.close();
}
