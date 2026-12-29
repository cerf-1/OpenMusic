// Run against npm start or the backend. API and media are controlled by this test.
import assert from 'node:assert/strict';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || '/usr/bin/google-chrome'});
const origin=process.env.UI_TEST_ORIGIN || 'http://127.0.0.1:4173';
const user={id:17,name:'Listener'};
let currentUser=user, failPrivateReads=false, failPlaylistDelete=false;
const artist={name:'Northbound',browse_id:'UC'+'a'.repeat(22),header_image:'./assets/cover-night.jpg'};
const song={video_id:'abc12345678',title:'Night Train',artist:artist.name,
  artist_credits:[{name:artist.name,browse_id:artist.browse_id}],
  cover_link:'./assets/cover-night.jpg',duration_seconds:180};
const album={id:'MPREb_library',title:'Night Lines',cover_link:'./assets/cover-night.jpg',
  artist_credits:song.artist_credits,tracks:[song]};
const likes={track:[],album:[]};
const playlists=new Map();
let history={};
let followed=[], signedIn=true, searchCalls=0, failAlbumLoad=false, failFollow=false;
const context=await browser.newContext({viewport:{width:1440,height:900}});
const page=await context.newPage();
page.setDefaultTimeout(7500);
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
await page.route('https://fonts.googleapis.com/**',route=>route.fulfill({contentType:'text/css',body:''}));
await page.addInitScript(({song,user})=>{
  const now=Date.now();
  const day=Math.floor((now-new Date(now).getTimezoneOffset()*60000)/86400000);
  if(!sessionStorage.getItem('seeded')){
    localStorage.setItem(`openmusic-listening-v1:account-${user.id}`,JSON.stringify({history:{
      [song.video_id]:{track:song,lastPlayed:now,days:{[day]:1}},
      older:{track:{...song,video_id:'00000000old',title:'Old first'},lastPlayed:now-60000,days:{[day]:1}}
    }}));
    localStorage.setItem('openmusic-playlists',JSON.stringify([{name:'Morning mix',tracks:[song]}]));
    sessionStorage.setItem('seeded','1');
  }
  window.audioPlayCalls=0;
  window.Audio=class extends EventTarget {
    constructor(){super(); this.paused=true; this.currentTime=0;}
    async play(){window.audioPlayCalls++; this.paused=false; this.dispatchEvent(new Event('playing'));}
    pause(){this.paused=true; this.dispatchEvent(new Event('pause'));}
    load(){}
  };
},{song,user});
await page.route('**/api/v1/**',async route=>{
  const request=route.request(), url=new URL(request.url());
  const path=url.pathname;
  const method=request.method();
  const response=(json,status=200)=>route.fulfill({json,status});
  if(path.endsWith('/auth/me')){
    return signedIn ? response({user:currentUser,csrf_token:'test'}) : response({},401);
  }
  if(path.endsWith('/auth/telegram/start'))return route.fulfill({status:204});
  if(path.endsWith('/auth/logout')){signedIn=false;return route.fulfill({status:204});}
  if(failPrivateReads && /^\/api\/v1\/(?:listening|playlists|likes|follows)(?:$|\/)/.test(path)){
    return response({error:{message:'Temporary failure.'}},503);
  }
  if(path.endsWith('/listening/import')){
    history=Object.fromEntries(request.postDataJSON().items.map(entry=>[entry.track.video_id,entry]));
    return response({history,on_repeat:[]});
  }
  if(path.endsWith('/listening'))return response({history,on_repeat:[]});
  if(path.endsWith('/playlists'))return response({items:[...playlists.values()]});
  if(path.includes('/playlists/')){
    assert.equal(request.headers()['x-csrf-token'],'test');
    const id=path.split('/').at(-1);
    if(method==='DELETE'){
      if(failPlaylistDelete)return response({error:{message:'Try deleting again.'}},503);
      playlists.delete(id);
      return route.fulfill({status:204});
    }
    playlists.set(id,{id,...request.postDataJSON()});
    return route.fulfill({status:204});
  }
  if(path.endsWith('/likes'))return response({items:likes[url.searchParams.get('type')],has_more:false});
  if(path.includes('/likes/')){
    const [type,source,source_id]=path.split('/').slice(-3);
    assert.equal(request.headers()['x-csrf-token'],'test');
    likes[type]=likes[type].filter(item=>item.source_id!==source_id);
    if(method==='DELETE')return route.fulfill({status:204});
    likes[type].unshift({...request.postDataJSON(),source,source_id});
    return response({saved:true});
  }
  if(path.endsWith('/follows'))return response({items:followed,has_more:false});
  if(path.endsWith('/follows/'+artist.browse_id)){
    assert.equal(request.headers()['x-csrf-token'],'test');
    if(failFollow)return response({error:{message:'Try following again.'}},503);
    if(method==='DELETE'){followed=[];return route.fulfill({status:204});}
    followed=[{browse_id:artist.browse_id,...request.postDataJSON()}];
    return response({saved:true});
  }
  if(path.endsWith('/recommendations'))return response({items:[{...song,album:{id:album.id,title:album.title}}]});
  if(path.endsWith('/discovery'))return response({artists:[artist],albums:failAlbumLoad?[]:[album]});
  if(path.endsWith('/artist'))return response(artist);
  if(path.endsWith('/search')){searchCalls++;return response({items:[song],has_more:false});}
  if(path.endsWith('/resolve'))return response({stream_url:origin+'/test-audio',duration_seconds:180});
  return route.abort();
});

const library=()=>page.getByRole('button',{name:'Your Library',exact:true}).click();
const filter=label=>page.getByRole('button',{name:label,exact:true}).click();
const heading=title=>page.getByRole('heading',{name:title,exact:true}).waitFor();
const albumOpen=()=>page.getByRole('button',{name:'Open '+album.title,exact:true}).click();
const close=()=>page.getByRole('button',{name:'Close',exact:true}).click();

try {
  await page.goto(origin);
  assert.equal(await page.locator('script[type="module"][src^="./app.js"]').count(),1);
  await library();
  await heading('Your Library');
  await page.locator('.user-profile').click();
  await page.getByRole('menuitem',{name:'Settings',exact:true}).click();
  page.once('dialog',async dialog=>{
    assert.match(dialog.message(),/into Listener/);
    await dialog.accept();
  });
  await page.getByRole('button',{name:'Import playlists from this device'}).click();
  await page.getByRole('button',{name:'Import playlists from this device'}).waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>localStorage.getItem('openmusic-playlists')),null);
  await library();
  await page.locator('#custom-playlists .collection-item').filter({hasText:'Morning mix'}).waitFor();
  const results=page.locator('#library-results');
  await results.getByText(song.title,{exact:true}).waitFor();
  assert.deepEqual(await results.locator('[data-library-tracks="recent"] .track-title').allTextContents(),['Night Train','Old first']);
  const search=page.getByRole('searchbox',{name:'Search your library'});
  await search.fill('  NIGHT  ');
  assert.deepEqual(await results.locator('.track-title').allTextContents(),['Night Train']);
  assert.equal(searchCalls,0);
  await search.fill('absent');
  await heading('No matches');
  await search.fill('');
  await results.getByRole('button',{name:'Play Night Train',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#player-title').textContent==='Night Train' &&
    document.body.classList.contains('is-playing'));
  assert.equal(await page.evaluate(()=>window.audioPlayCalls),1);
  await page.locator('.sidebar [data-action="new-playlist"]').click();
  await page.getByRole('textbox',{name:'Playlist name'}).fill('Night ride');
  await page.getByRole('dialog').getByRole('button',{name:'Create playlist'}).click();
  await heading('Night ride');
  await page.getByRole('dialog').getByText(song.title,{exact:true}).waitFor();
  await close();
  await results.getByRole('button',{name:'Like track',exact:true}).first().click();
  await filter('Songs');
  await results.getByText(song.title,{exact:true}).waitFor();

  await page.locator('.nav-item[data-view="home"]').click();
  await albumOpen();
  await page.getByRole('button',{name:'Like album',exact:true}).click();
  await page.getByRole('button',{name:'Unlike album',exact:true}).waitFor();
  await close();

  await library();
  await filter('Recent');
  await results.getByRole('link',{name:artist.name}).first().click();
  failFollow=true;
  await page.getByRole('button',{name:'Follow',exact:true}).click();
  await page.getByText('Try following again.').waitFor();
  failFollow=false;
  await page.getByRole('button',{name:'Follow',exact:true}).click();
  await page.getByRole('button',{name:'Following',exact:true}).waitFor();
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await filter('Artists');
  await results.getByRole('button',{name:/Northbound/}).waitFor();

  failAlbumLoad=true;
  // Start outside Home so the liked album has to load its own tracks.
  await page.goto(origin+'/settings');
  await library();
  await filter('Playlists');
  const nightRide=results.getByRole('button',{name:/Night ride/});
  const sidebarNightRide=page.locator('#custom-playlists').getByRole('button',{name:/Night ride/});
  await sidebarNightRide.waitFor();
  await nightRide.click();
  const deletePlaylist=page.getByRole('dialog',{name:'Night ride'}).getByRole('button',{name:'Delete playlist'});
  page.once('dialog',async dialog=>{
    assert.match(dialog.message(),/Night ride/);
    await dialog.dismiss();
  });
  await deletePlaylist.click();
  await deletePlaylist.waitFor();
  failPlaylistDelete=true;
  page.once('dialog',dialog=>dialog.accept());
  await deletePlaylist.click();
  await page.getByRole('alert').getByText('Try deleting again.').waitFor();
  failPlaylistDelete=false;
  page.once('dialog',dialog=>dialog.accept());
  await deletePlaylist.click();
  await page.getByRole('dialog',{name:'Night ride'}).waitFor({state:'hidden'});
  await nightRide.waitFor({state:'hidden'});
  await sidebarNightRide.waitFor({state:'hidden'});
  await results.getByRole('button',{name:/Morning mix/}).waitFor();

  await filter('Albums');
  await albumOpen();
  await page.getByText('Could not load album tracks.').waitFor();
  failAlbumLoad=false;
  await page.getByRole('button',{name:'Retry',exact:true}).click();
  await page.getByRole('dialog').getByText(song.title,{exact:true}).waitFor();
  await page.getByRole('button',{name:'Unlike album',exact:true}).click();
  await page.getByRole('button',{name:'Like album',exact:true}).waitFor();
  await close();
  await heading('No liked albums yet');

  await filter('Artists');
  await results.getByRole('button',{name:/Northbound/}).click();
  await page.getByRole('button',{name:'Following',exact:true}).click();
  await page.getByRole('button',{name:'Follow',exact:true}).waitFor();
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await heading('No followed artists yet');

  await filter('Songs');
  await results.getByRole('button',{name:'Unlike track',exact:true}).click();
  await heading('No liked songs yet');
  await page.evaluate(()=>{
    localStorage.setItem('openmusic-home-recommendations:v1:account-17','{"seeds":["old"]}');
  });
  const neighbor=await context.newPage();
  await neighbor.route('**/session-test',route=>route.fulfill({contentType:'text/html',body:'<title>Session change</title>'}));
  // Signal the new login before the old account's library can be shown under the new name.
  await neighbor.goto(origin+'/session-test');
  likes.album=[{...album,source:'youtube',source_id:album.id}];
  followed=[{browse_id:artist.browse_id,name:artist.name}];
  await page.goto(origin+'/settings');
  assert.equal(await page.evaluate(()=>localStorage.getItem('openmusic-home-recommendations:v1:account-17')),null);
  await library();
  await filter('Playlists');
  await results.getByRole('button',{name:/Morning mix/}).waitFor();
  assert.equal(await nightRide.count(),0);
  await filter('Albums');
  await results.getByRole('button',{name:album.title,exact:true}).waitFor();
  currentUser={id:18,name:'Next account'};
  failPrivateReads=true;
  await neighbor.evaluate(()=>{
    const channel=new BroadcastChannel('openmusic:session-changed');
    channel.postMessage('changed');
    channel.close();
  });
  await page.getByText('Some saved music could not be loaded.',{exact:false}).waitFor();
  assert.equal(await results.getByRole('button',{name:album.title,exact:true}).count(),0);
  assert.equal(await page.locator('#custom-playlists').getByText('Morning mix').count(),0);
  await filter('Artists');
  assert.equal(await results.getByRole('button',{name:/Northbound/}).count(),0);
  await neighbor.close();
  await page.locator('.user-profile').click();
  await page.getByRole('menuitem',{name:'Log Out',exact:true}).click();
  await filter('All');
  assert.equal(await results.getByRole('button',{name:/Morning mix/}).count(),0);
  assert.equal(await results.getByText(song.title,{exact:true}).count(),0);
  const [loginRequest]=await Promise.all([
    page.waitForRequest(request=>new URL(request.url()).pathname==='/api/v1/auth/telegram/start'),
    results.getByRole('button',{name:'Sign in',exact:true}).click()
  ]);
  assert.equal(loginRequest.isNavigationRequest(),true);
  assert.equal(loginRequest.frame(),page.mainFrame());
  assert.equal(await page.getByRole('dialog',{name:'Sign in'}).count(),0);

  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:844});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth),
      `Library overflows at ${width}px`);
  }
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
}
