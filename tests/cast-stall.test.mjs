// cast.js with a simulated speaker and clock: "playing" must not stay on screen
// when the speaker stopped, got stuck or never started.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const src = readFileSync(new URL("../cast.js", import.meta.url), "utf8");
function make(o={}){
 let now=1e9,id=0,T=new Map(),logs=[],ui=[],L={},loads=[],ended=0;
 const $f=f=>{if(typeof f=='function'){f();return}return jq};const jq=new Proxy({},{get:(t,k)=>()=>jq});
 class D extends Date{static now(){return now}}
 const media={mediaSessionId:1,currentItemId:1,playerState:'PLAYING',items:[{itemId:1}],media:{duration:153,customData:{file:'a.mp3'},metadata:{title:'a'}},l:[],
  addUpdateListener(f){this.l.push(f)},getStatus(r,ok,bad){o.status?o.status(media,ok,bad):0},play(r,ok){},pause(){}};
 const sess={media:[media],queueLoad(r,ok,bad){loads.push([ok,bad])}};
 const S={getSessionObj:()=>sess,getVolume:()=>1,getCastDevice:()=>({friendlyName:'Office'}),loadMedia:()=>new Promise((a,b)=>loads.push([a,b]))};
 const rp={currentTime:0,duration:153,playerState:'PLAYING',volumeLevel:1};
 const E=n=>new Proxy({},{get:(t,k)=>k});
 const ended_=[],local=[];
 const ctx={endCurrentSession(stop){ended_.push(stop);L.SESSION_STATE_CHANGED({sessionState:'SESSION_ENDED',session:S})},getCurrentSession:()=>S,getCastState:()=>'CONNECTED',setOptions(){},addEventListener:(k,f)=>L[k]=f};
 const C=function(...a){this.a=a};
 const w={console:{log:m=>logs.push(m),warn(){},error(){}},Date:D,Math,JSON,URL,Promise,Infinity,isFinite,$:$f,
  setTimeout:(f,ms,...a)=>{T.set(++id,{at:now+(ms||0),f:()=>f(...a)});return id},clearTimeout:i=>T.delete(i),
  setInterval:(f,ms)=>{T.set(++id,{at:now+ms,f,ms});return id},
  document:{hidden:false,addEventListener(){}},addEventListener(){},location:{hostname:'x'},navigator:{},
  chrome:{cast:{Image:C,ErrorCode:{SESSION_ERROR:'session_error'},AutoJoinPolicy:{},media:{DEFAULT_MEDIA_RECEIVER_APP_ID:1,PlayerState:E(),IdleReason:E(),StreamType:E(),MediaInfo:C,MusicTrackMediaMetadata:C,QueueItem:C,SeekRequest:C,LoadRequest:C,QueueLoadRequest:C,QueueInsertItemsRequest:C,QueueRemoveItemsRequest:C}}},
  cast:{framework:{CastContext:{getInstance:()=>ctx},RemotePlayer:function(){return rp},RemotePlayerController:function(){return{addEventListener:(k,f)=>L[k]=f,stop(){},seek(){},setVolumeLevel(){}}},RemotePlayerEventType:E(),CastState:E(),SessionState:E(),CastContextEventType:E()}},
  playing:false,songName:'a.mp3',siteTitle:'',activeClass:'',fallbackArtwork:'f',coverCache:{},duration:0,repeatMode:'off',shuffle:0,autoplayNext:1,
  player:{remote:null,audio:()=>({pause(){}}),handoff:()=>({time:0,playing:false}),isRemote(){return !!this.remote},load(n,opts){if(this.remote)return this.remote.load(n,n,opts.startTime,opts.autoplay);local.push([n,opts.startTime,opts.autoplay])},play(){local.push('play')},localVolume:()=>1},
  setPlayingUI(p){w.playing=p;ui.push(p)},findIndexByFilename:()=>'0',updateTitle(){},updateMediaMetadata(){},updateVolumeIcon(){},formatTime:String,updateTime(){},showToast(){},
  songUrl:n=>n,songInfo:()=>({}),coverKnown:()=>true,resolveCover:(n,cb)=>o.noCover?0:cb(null),upcomingSongs:()=>[],getSongNameByIndex:()=>null,onSongEnded(){ended++},skipBadSpot(){},showSong(){}};
 w.window=w;vm.createContext(w);vm.runInContext(src,w);w.__onGCastApiAvailable(true);
 L.SESSION_STATE_CHANGED({sessionState:'SESSION_RESUMED',session:S});
 return {w,media,rp,L,loads,logs,local,stops:ended_,ended:()=>ended,run(ms,each){const end=now+ms;for(;;){let n=null;for(const[i,t]of T)if(t.at<=end&&(!n||t.at<n[1].at))n=[i,t];if(!n)break;if(each)each(n[1].at-now);now=Math.max(now,n[1].at);n[1].ms?n[1].at+=n[1].ms:T.delete(n[0]);n[1].f()}if(each)each(end-now);now=end}};
}
const cases={
 'paused on speaker, report lost':()=>{const t=make({status:(m,ok)=>{m.playerState='PAUSED';ok()}});t.run(25e3);assert(!t.w.playing)},
 'buffering forever, then Play reloads':()=>{const t=make({status:(m,ok)=>ok()});t.media.playerState='BUFFERING';t.run(20e3);assert(t.w.playing,'too early');t.run(30e3);assert(!t.w.playing);t.w.player.remote.play();assert.equal(t.loads.length,1)},
 'buffering recovers':()=>{const t=make({status:(m,ok)=>ok()});t.media.playerState='BUFFERING';t.run(50e3);assert(!t.w.playing);t.media.playerState=t.rp.playerState='PLAYING';t.L.PLAYER_STATE_CHANGED();assert(t.w.playing)},
 'nothing on speaker':()=>{const t=make();t.media.playerState='IDLE';t.run(20e3);assert(!t.w.playing)},
 'no answer':()=>{const t=make();t.run(40e3);assert(!t.w.playing);t.media.l[0]();assert(t.w.playing,'spoke again')},
 'no answer while hidden is left alone':()=>{const t=make();t.w.document.hidden=true;t.run(60e3);assert(t.w.playing)},
 'normal playback untouched':()=>{let n=0;const t=make({status:(m,ok)=>{n++;ok()}});t.run(100e3,d=>t.rp.currentTime+=d/1000);assert(t.w.playing);assert.equal(n,0);assert.equal(t.ended(),0)},
 'the SDK loses the media between queued songs':()=>{
  const t=make({status:(m,ok)=>ok()}),seeks=[];let at=0,shown=null,stopped=0;
  t.w.updateTime=()=>{shown=[t.w.player.remote.getTime(),t.w.player.remote.getDuration()]};
  Object.assign(t.media,{getEstimatedTime:()=>at,seek:(r,ok)=>seeks.push([r.currentTime,ok]),stop(){stopped++}});
  Object.assign(t.media,{idleReason:'FINISHED',currentItemId:2,media:{duration:271,customData:{file:'b.mp3'}}});
  Object.assign(t.rp,{isMediaLoaded:false,currentTime:0,duration:0,playerState:null});
  t.media.l[0]();t.L.PLAYER_STATE_CHANGED();assert(t.w.playing);
  t.run(60e3,d=>{if(t.media.playerState==='PLAYING')at+=d/1000});
  assert(t.w.playing);assert(shown[0]>=59,'time moves');assert.equal(shown[1],271);
  assert(!t.logs.some(l=>/stands still/.test(l)));
  t.w.player.remote.seek(200);assert.equal(seeks[0][0],200);assert.equal(t.w.player.remote.getTime(),200);
  at=200;seeks[0][1]();at=201;assert.equal(t.w.player.remote.getTime(),201);
  t.media.playerState='PAUSED';t.media.l[0]();assert(!t.w.playing,'paused elsewhere');
  let resumed=0;t.media.play=()=>resumed++;
  t.media.playerState='BUFFERING';t.w.playing=true;t.run(50e3);assert(!t.w.playing,'stalled');
  t.media.playerState='PLAYING';t.media.l[0]();assert(t.w.playing);
  t.media.playerState='PAUSED';t.media.l[0]();t.w.player.remote.play();
  assert.equal(resumed,1);assert.equal(t.loads.length,0,'resumes after a stall, no reload');
  t.media.playerState='PLAYING';t.media.l[0]();
  t.w.player.remote.stop();assert.equal(stopped,1);
  t.w.setPlayingUI(false);shown=null;t.media.l[0]();t.run(5e3);
  assert(!t.w.playing,'stays stopped');assert.equal(shown,null,'no old time after Stop')},
 'failed load shows paused':()=>{const t=make();t.w.player.remote.load('b','b',0,true);t.media.playerState='IDLE';t.run(60e3);assert.equal(t.loads.length,2);assert(!t.w.playing)},
 'cover never comes':()=>{const t=make({noCover:1});t.w.player.remote.load('b','b',0,true);t.run(6e3);assert.equal(t.loads.length,1)},
 'moving to this device stops the speaker and plays on here, once':()=>{const t=make();t.w.castEndAction='pause';t.rp.currentTime=42;t.w.castStop();t.run(5e3);assert.deepEqual(t.stops,[true]);assert.deepEqual(t.local,[['a.mp3',42,true]]);assert.equal(t.w.player.remote,null);t.w.castStop();assert.equal(t.stops.length,1)},
 'moving a paused song to this device leaves it paused':()=>{const t=make();t.w.playing=false;t.rp.currentTime=42;t.w.castStop();t.run(5e3);assert.deepEqual(t.local,[['a.mp3',42,false]])},
 'another device playing is left alone':()=>{const t=make();t.w.player.remote={};t.run(60e3);assert(t.w.playing)},
};
for (const [name, run] of Object.entries(cases)) test(name, run);
