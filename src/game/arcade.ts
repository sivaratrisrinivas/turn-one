import type { AiCarState, CrashInfo, CrashScar, SimState, TrackDef } from "./types.ts";
import { sampleTrack, trackToWorld } from "./tracks.ts";
import { waypointAt, smoothstep } from "./waypoints.ts";
import { progressiveStage } from "./raceStages.ts";
import { hashString } from "./prng.ts";

export const ARCADE_RETRIES=3;
export const RECOVERY_SECONDS=1.25;
export const ARCADE_TELL_TICKS=22; // 367ms before the rival moves.
export const IMPACT_TINT_SECONDS=4/60;
const SPAWN_DISTANCE=76;
type TrafficPattern = {kind:"single"} | {kind:"door";startTick:number;pairId:number};
type TrafficCar = AiCarState & {traffic:true;side:-1|1} & TrafficPattern;
interface Hunter {id:number;startTick:number;s:number;d:number;v:number;side:-1|1}
type ArcadeRunBase = {
  retriesLeft:number;
  damageEvents:number;
  invulnTimer:number;
  nextSpawnS:number;
  nextTrafficId:number;
  trafficCars:TrafficCar[];
  scars:CrashScar[];
  lastImpact:CrashInfo|null;
}
export type ArcadeRun = ArcadeRunBase & ({kind:"classic"} | {kind:"tactical";hunter:Hunter|null});
export function createArcadeRun(tactical = false):ArcadeRun{
  return {retriesLeft:ARCADE_RETRIES,damageEvents:0,invulnTimer:0,nextSpawnS:155,nextTrafficId:100,trafficCars:[],scars:[],lastImpact:null,
    ...(tactical ? {kind:"tactical",hunter:null} : {kind:"classic"})
  };
}
function clamp(x:number,lo:number,hi:number):number{return Math.max(lo,Math.min(hi,x));}
// Both cars have the same clock. Each change is signalled for 0.4s before moving.
export function doorPhase(startTick:number,tick:number) {
  const t = (tick-startTick)%300;
  const openness = smoothstep(24,60,t)*(1-smoothstep(210,246,t));
  const cue = t<60 ? "OPENING" : t<186 ? "OPEN" : t<246 ? "CLOSING" : "NARROW";
  return {openness,cue};
}

function trafficLane(state:SimState,s:number,car:Pick<TrafficCar,"side"> & TrafficPattern):number{
  const hw=sampleTrack(state.track,s).halfWidth;
  const ref=waypointAt(state.safeControlWaypoints,s+10).d;
  if (car.kind === "single") return clamp(ref+car.side*5.45,-hw+1.4,hw-1.4);
  const gap = 3.6 + 1.85*doorPhase(car.startTick,state.tick).openness;
  return clamp(ref,-hw+1.4+gap,hw-1.4-gap)+car.side*gap;
}
function placeTraffic(track:TrackDef,car:TrafficCar,d:number):TrafficCar{
  const point=trackToWorld(track,car.s,d);
  return {...car,d,x:point.x,y:point.y,heading:point.heading+car.yawOffset};
}
/** Spawn offscreen; preserve world position, pace and lane. Traffic never counts as a ranked rival. */
export function updateArcadeTraffic(state:SimState,dt:number):void {
  const a=state.arcade;if(!a)return;
  const stage = progressiveStage(state.mode,state.track,state.player.s);
  const p=state.player;
  a.trafficCars=a.trafficCars.map(car=> {
    const moved={...car,s:car.s+car.v*dt};
    const d=trafficLane(state,moved.s,moved);
    if(moved.kind==="door")moved.yawOffset=Math.atan2((d-car.d)/dt,moved.v);
    return placeTraffic(state.track,moved,d);
  }).filter(car=>car.s>=p.s-44&&car.s<=p.s+175&&car.s<=state.track.finishS+125);
  while(p.s>=a.nextSpawnS&&p.s<state.track.finishS){
    const id=a.nextTrafficId++;
    const side = hashString(state.mode.seed+":traffic:"+id)%2 === 0 ? 1 : -1;
    const door=a.kind==="tactical" && stage && stage.level>1 && id%(stage.level===2?6:5)===0;
    const s=p.s+102;
    const ordinaryPace=(stage?.trafficPace ?? 33)+hashString(state.mode.seed+":pace:"+id)%8;
    const v=Math.min(ordinaryPace,Math.max(16,p.v-8));
    const first:TrafficCar={id,side,traffic:true,archetype:"clean-leader",s,d:0,v,
      x:0,y:0,heading:0,yawOffset:0,isBraking:false,isSpinning:false,
      ...(door ? {kind:"door",pairId:id,startTick:state.tick-hashString(state.mode.seed+":door:"+id)%300} : {kind:"single"})
    };
    const spawn = (car:TrafficCar) => a.trafficCars.push(placeTraffic(state.track,car,trafficLane(state,s,car)));
    spawn(first);
    if(door)spawn({...first,id:a.nextTrafficId++,side:side===1?-1:1});
    a.nextSpawnS+=stage?.trafficGap ?? SPAWN_DISTANCE;
  }
}
// A real ranked car keeps its own momentum, rather than snapping to the player's position.
export function updateHunter(state:SimState,dt:number):void {
  const a=state.arcade;
  if(a?.kind!=="tactical")return;
  if(!a.hunter){
    const leader=state.aiCars.reduce((best,car)=>car.s>best.s?car:best);
    if(state.player.s>=leader.s)a.hunter={id:leader.id,startTick:state.tick,s:leader.s,d:leader.d,v:leader.v,
      side:leader.d>=waypointAt(state.safeControlWaypoints,leader.s+10).d?1:-1};
    return;
  }
  const h=a.hunter;
  const car=state.aiCars.find(c=>c.id===h.id);
  if(!car)return;
  // Fixed 4s attack/coast rhythm; speed capped independently of player inputs.
  const target=(state.tick-h.startTick)%240<100?76:56;
  const prevV=h.v,prevD=h.d;
  h.v+=clamp(target-h.v,-12*dt,12*dt);
  h.s+=h.v*dt;
  const width=sampleTrack(state.track,h.s).halfWidth-1.4;
  const lane=clamp(waypointAt(state.safeControlWaypoints,h.s+10).d+h.side*5.45,-width,width);
  h.d=clamp(h.d+clamp(lane-h.d,-7*dt,7*dt),-width,width);
  const p=trackToWorld(state.track,h.s,h.d);
  const yawOffset=Math.atan2((h.d-prevD)/dt,h.v);
  Object.assign(car,{s:h.s,d:h.d,v:h.v,x:p.x,y:p.y,heading:p.heading+yawOffset,yawOffset,
    isBraking:h.v<prevV,isSpinning:false,defending:undefined,reactionBrake:undefined});
}
/** A crash consumes a retry and costs speed, not a new race or modal. */
export function recoverArcadeImpact(state:SimState,a:ArcadeRun,info:CrashInfo):boolean {
  if(a.retriesLeft===0)return false;
  a.retriesLeft--;a.damageEvents++;a.invulnTimer=RECOVERY_SECONDS;a.lastImpact=info;
  a.scars.push({attemptNumber:a.damageEvents,x:info.x,y:info.y,heading:info.heading,crashTick:state.tick,skidTrail:state.recentTrail.slice(-12)});
  const p=state.player,hw=sampleTrack(state.track,p.s).halfWidth;
  const cars=[...state.aiCars,...a.trafficCars].filter(c=>Math.abs(c.s-p.s)<11);
  const candidates=[waypointAt(state.safeControlWaypoints,p.s).d,0,-3,3,-6,6].map(d=>clamp(d,-hw+2.1,hw-2.1));
  const clearance=(d:number)=>Math.min(8,...cars.map(c=>Math.abs(d-c.d)));
  const chosen=candidates.reduce((best,d)=>clearance(d)>clearance(best)?d:best,candidates[0]);
  p.d=chosen;p.v=Math.max(36,p.v*.72);p.vd=0;p.steerBufferTimer=0;p.steerBufferDir=0;p.boostTimer=0;
  const point=trackToWorld(state.track,p.s,p.d);p.x=point.x;p.y=point.y;p.heading=point.heading;
  state.hitStopTimer=0; // no freeze or extra launch
  return true;
}
