// Serve the actual renderer and engine from a checkout, independent of React/HUD.
// Usage: node scripts/render_audit.mjs [source root] [port]
// With a baseline checkout, point a second instance at that root for same-input A/B.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { stripTypeScriptTypes } from "node:module";

const root = path.resolve(process.argv[2] || ".");
const port = Number(process.argv[3] || 4172);
const page = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;overflow:hidden;background:#080b10}canvas{width:100vw;height:100vh;display:block}</style><canvas></canvas><script type="module">
import {renderSimulation} from '/src/game/renderer.ts';
import {createSimulation,stepSimulation,replayInputsToGhostFrames} from '/src/game/engine.ts';
import {getPracticeMode,getGauntletMode,getDailyMode,sampleTrack} from '/src/game/tracks.ts';
import {encodeGhostChallenge} from '/src/game/ghostCodec.ts';
const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d');
let state,scars=[],best=[],ghosts=[],unlocked=0,quality='high',reduced=false,autopilot=true;
function safeInput(sim){
  const p=sim.player,wps=sim.safeControlWaypoints,look=p.s+10;
  let ref={d:wps[0].d,v:wps[0].targetV};
  for(let i=0;i<wps.length-1;i++){
    const a=wps[i],b=wps[i+1];
    if(look>a.s&&look<=b.s){const t=(look-a.s)/Math.max(1,b.s-a.s),u=t*t*(3-2*t);ref={d:a.d+(b.d-a.d)*u,v:a.targetV+(b.targetV-a.targetV)*u};break}
    if(look>b.s)ref={d:b.d,v:b.targetV};
  }
  let target=ref.d;
  for(const car of sim.aiCars){const ds=car.s-p.s;if(ds>-3.5&&ds<16&&Math.abs(target-car.d)<3){
    const side=target-car.d>=0?1:-1,hw=sampleTrack(sim.track,look).halfWidth,candidate=car.d+side*3.3;
    target=Math.abs(candidate)<hw-1.5?candidate:car.d-side*3.3;
  }}
  const hw=sampleTrack(sim.track,p.s).halfWidth;target=Math.max(-(hw-1.6),Math.min(hw-1.6,target));
  const err=target-(p.d+p.vd*.14);
  return {left:err<-.25,right:err>.25,brake:p.v>ref.v+2.5};
}
window.reset=(track,opts={})=>{
  const mode=track==='gauntlet'?getGauntletMode('visual-audit'):track.startsWith('daily:')?getDailyMode(track.slice(6)):getPracticeMode(track);
  state=createSimulation(mode);state.status='running';quality=opts.quality||'high';reduced=!!opts.reduced;
  autopilot=opts.autopilot!==false;unlocked=opts.chalk?state.track.finishS:0;scars=[];best=[];ghosts=[];
  if(opts.chalk){
    const failed=createSimulation(mode);while(failed.status!=='crashed'&&failed.tick<180&&failed.status!=='finished')stepSimulation(failed,{left:true,right:false,brake:false});
    if(failed.crash){scars=[{attemptNumber:1,x:failed.crash.x,y:failed.crash.y,heading:failed.player.heading,skidTrail:failed.recentTrail}];
      ghosts=[{kind:'attempt',label:'#1',attemptNumber:1,finishTime:failed.time,frames:replayInputsToGhostFrames(mode,failed.recordedInputs).frames}];}
  }
  const t=performance.now();draw();return performance.now()-t;
};
function advanceOne(input){stepSimulation(state,input|| (autopilot?safeInput(state):{left:false,right:false,brake:false}));}
window.advance=(n,input)=>{for(let i=0;i<n;i++)advanceOne(input);draw();return readState();};
window.readState=()=>({status:state.status,tick:state.tick,time:state.time,s:state.player.s,d:state.player.d,speed:state.player.v,position:state.position,track:state.track.id,nearMiss:state.nearMissCount});
window.challenge=()=>encodeGhostChallenge(state.mode,state.time,state.recordedInputs,state.launchQuality);
window.draw=()=>{const dpr=Math.min(quality==='low'?1:quality==='balanced'?1.5:2,devicePixelRatio),w=innerWidth,h=innerHeight;if(canvas.width!==Math.floor(w*dpr)||canvas.height!==Math.floor(h*dpr)){canvas.width=Math.floor(w*dpr);canvas.height=Math.floor(h*dpr)}ctx.setTransform(dpr,0,0,dpr,0,0);renderSimulation(ctx,w,h,state,{clues:{unlockedS:unlocked,path:best},scars,ghosts,options:{quality,reducedMotion:reduced}});};
window.bench=async(n=240)=>{const durations=[],intervals=[];let prev=performance.now();for(let i=0;i<n;i++)await new Promise(resolve=>requestAnimationFrame(now=>{intervals.push(now-prev);prev=now;const t=performance.now();advanceOne();draw();durations.push(performance.now()-t);resolve()}));return {durations,intervals,state:readState()};};
window.reset('monza-t1');window.ready=true;
</script>`;
http
  .createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/") {
      res.setHeader("Content-Type", "text/html");
      res.end(page);
      return;
    }
    if (!/^\/src\/game\/[a-zA-Z0-9_-]+\.ts$/.test(url.pathname)) {
      res.statusCode = 404;
      res.end();
      return;
    }
    try {
      res.setHeader("Content-Type", "text/javascript");
      res.end(
        stripTypeScriptTypes(
          fs.readFileSync(path.join(root, url.pathname), "utf8"),
          { mode: "strip" },
        ),
      );
    } catch (e) {
      res.statusCode = 500;
      res.end(String(e));
    }
  })
  .listen(port, "127.0.0.1");
