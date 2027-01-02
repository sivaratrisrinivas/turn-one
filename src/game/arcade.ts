import type { AiCarState, CrashInfo, CrashScar, SimState, TrackDef } from "./types.ts";
import { sampleTrack, trackToWorld } from "./tracks.ts";
import { hashString } from "./prng.ts";

export const ARCADE_RETRIES=3;
export const RECOVERY_SECONDS=1.25;
export const ARCADE_TELL_TICKS=22; // 367ms before the rival moves.
export const IMPACT_TINT_SECONDS=4/60;
const SPAWN_DISTANCE=76;
type TrafficCar=AiCarState & {traffic:true;side:-1|1};
export interface ArcadeRun {
  retriesLeft:number;
  damageEvents:number;
  invulnTimer:number;
  nextSpawnS:number;
  nextTrafficId:number;
  trafficCars:TrafficCar[];
  scars:CrashScar[];
  lastImpact:CrashInfo|null;
}
export function createArcadeRun():ArcadeRun{
  return {retriesLeft:ARCADE_RETRIES,damageEvents:0,invulnTimer:0,nextSpawnS:155,nextTrafficId:100,trafficCars:[],scars:[],lastImpact:null};
}
function clamp(x:number,lo:number,hi:number):number{return Math.max(lo,Math.min(hi,x));}
function corridor(state:SimState,s:number):number{
  const w=state.safeControlWaypoints;
  for(let i=1;i<w.length;i++)if(s<=w[i].s){
    const a=w[i-1],b=w[i],t=clamp((s-a.s)/(b.s-a.s),0,1),u=t*t*(3-2*t);
    return a.d+(b.d-a.d)*u;
  }
  return w.at(-1)!.d;
}
function trafficLane(state:SimState,s:number,side:-1|1):number{
  const hw=sampleTrack(state.track,s).halfWidth;
  const ref=corridor(state,s+10);
  return clamp(ref+side*5.45,-hw+1.4,hw-1.4);
}
function placeTraffic(track:TrackDef,car:TrafficCar,d:number):TrafficCar{
  const point=trackToWorld(track,car.s,d);
  return {...car,d,x:point.x,y:point.y,heading:point.heading};
}
/** Spawn offscreen; preserve world position, pace and lane. Traffic never counts as a ranked rival. */
export function updateArcadeTraffic(state:SimState,dt:number):void {
  const a=state.arcade;if(!a)return;
  const p=state.player;
  a.trafficCars=a.trafficCars.map(car=> {
    const moved={...car,s:car.s+car.v*dt};
    return placeTraffic(state.track,moved,trafficLane(state,moved.s,moved.side));
  }).filter(car=>car.s>=p.s-44&&car.s<=p.s+175&&car.s<=state.track.finishS+125);
  while(p.s>=a.nextSpawnS&&p.s<state.track.finishS){
    const id=a.nextTrafficId++;
    const side=(hashString(state.mode.seed+":traffic:"+id)%2===0?1:-1) as -1|1;
    const s=p.s+102;
    const d=trafficLane(state,s,side);
    const ordinaryPace=33+hashString(state.mode.seed+":pace:"+id)%8;
    // Choose a plausible slow vehicle speed at spawn. Do not rubber-band existing traffic.
    const v=Math.min(ordinaryPace,Math.max(16,p.v-8));
    a.trafficCars.push(placeTraffic(state.track,{
      id,side,traffic:true,archetype:"clean-leader",color:"#7c9ab2",accent:"#d8e3e7",s,d,v,
      x:0,y:0,heading:0,yawOffset:0,isBraking:false,isSpinning:false,maneuverActive:false
    },d));
    a.nextSpawnS+=SPAWN_DISTANCE;
  }
}
/** A crash consumes a retry and costs speed, not a new race or modal. */
export function recoverArcadeImpact(state:SimState,info:CrashInfo):boolean {
  const a=state.arcade!;
  if(a.retriesLeft===0)return false;
  a.retriesLeft--;a.damageEvents++;a.invulnTimer=RECOVERY_SECONDS;a.lastImpact=info;
  a.scars.push({attemptNumber:a.damageEvents,x:info.x,y:info.y,heading:info.heading,crashTick:state.tick,skidTrail:state.recentTrail.slice(-12)});
  const p=state.player,hw=sampleTrack(state.track,p.s).halfWidth;
  const cars=[...state.aiCars,...a.trafficCars].filter(c=>Math.abs(c.s-p.s)<11);
  const candidates=[corridor(state,p.s),0,-3,3,-6,6].map(d=>clamp(d,-hw+2.1,hw-2.1));
  const clearance=(d:number)=>Math.min(8,...cars.map(c=>Math.abs(d-c.d)));
  const chosen=candidates.reduce((best,d)=>clearance(d)>clearance(best)?d:best,candidates[0]);
  p.d=chosen;p.v=Math.max(36,p.v*.72);p.vd=0;p.steerBufferTimer=0;p.steerBufferDir=0;p.boostTimer=0;
  const point=trackToWorld(state.track,p.s,p.d);p.x=point.x;p.y=point.y;p.heading=point.heading;
  state.hitStopTimer=0; // no freeze or extra launch
  return true;
}
