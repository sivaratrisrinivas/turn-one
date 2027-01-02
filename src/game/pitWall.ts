import { compactRunUrl, decodeGhostChallenge, decodeInputStream, encodeGhostChallenge, type DecodedGhostChallenge } from "./ghostCodec.ts";
import { reconstructRun } from "./practiceLab.ts";
import type { AttemptRecord, GameMode, SimState } from "./types.ts";

export type PitAction = "brake" | "left" | "right";
export interface PitMark {tick:number; action:PitAction}
export const PIT_ACTION_LABELS:Record<PitAction,string>={brake:"BRAKE HERE",left:"MOVE LEFT HERE",right:"MOVE RIGHT HERE"};

export type PitLink =
  | {kind:"coach";originalCode:string;original:DecodedGhostChallenge}
  | {kind:"drive";originalCode:string;original:DecodedGhostChallenge;mark:PitMark}
  | {kind:"result";originalCode:string;original:DecodedGhostChallenge;mark:PitMark;resultCode:string;result:DecodedGhostChallenge};

function parseMark(raw:string, count:number):PitMark|null{
  const m=/^([0-9a-z]{1,4})\.(brake|left|right)$/.exec(raw);
  if(!m)return null;
  const tick=parseInt(m[1],36);
  const action=m[2];
  if(!Number.isInteger(tick)||tick<0||tick>=count || (action!=="brake"&&action!=="left"&&action!=="right"))return null;
  return {tick,action};
}
function sameRace(a:DecodedGhostChallenge,b:DecodedGhostChallenge):boolean{
  return JSON.stringify(a.mode)===JSON.stringify(b.mode)&&a.launchQuality===b.launchQuality;
}
function actualTerminal(run:DecodedGhostChallenge):SimState|null{
  if(run.mode.kind==="gauntlet")return null;
  const s=reconstructRun(run.mode,run.inputs,run.launchQuality);
  // Reject a claimed finish time or trailing inputs that don't match the engine.
  if(s.tick!==run.inputs.length||Math.abs(Math.round(s.time*1000)-run.finishTimeMs)>1)return null;
  return s.status==="crashed"||s.status==="finished"?s:null;
}

/** All received values are untrusted. Mark coordinates come only from a deterministic replay. */
export function parsePitLink(params:URLSearchParams):PitLink|null{
  const originalCode=params.get("pit");
  if(!originalCode || params.getAll("pit").length!==1 || params.getAll("mark").length>1 || params.getAll("result").length>1 || params.has("ghost"))return null;
  const original=decodeGhostChallenge(originalCode);
  if(!original||actualTerminal(original)?.status!=="crashed")return null;
  const raw=params.get("mark"),resultCode=params.get("result");
  if(raw===null)return resultCode===null?{kind:"coach",originalCode,original}:null;
  const mark=parseMark(raw,original.inputs.length);
  if(!mark)return null;
  if(resultCode===null)return {kind:"drive",originalCode,original,mark};
  const result=decodeGhostChallenge(resultCode);
  if(!result||!sameRace(original,result)||!actualTerminal(result))return null;
  return {kind:"result",originalCode,original,mark,resultCode,result};
}

export function pitRequest(mode:GameMode,attempt:AttemptRecord):PitLink|null{
  if(mode.kind==="gauntlet"||attempt.won||!attempt.rleInputs)return null;
  const inputs=decodeInputStream(attempt.rleInputs);
  if(!inputs?.length)return null;
  const code=encodeGhostChallenge(mode,attempt.time,inputs,attempt.launchQuality??"normal");
  return parsePitLink(new URLSearchParams({pit:code}));
}

export function pitUrl(base:string, originalCode:string,mark?:PitMark,resultCode?:string):string{
  const url=new URL(base);
  url.search="";url.hash="";
  url.searchParams.set("pit",originalCode);
  if(mark)url.searchParams.set("mark",`${mark.tick.toString(36)}.${mark.action}`);
  if(resultCode)url.searchParams.set("result",resultCode);
  return compactRunUrl(url);
}

export interface PitWorldMark extends PitMark {x:number;y:number;s:number}
export function locatePitMark(original:DecodedGhostChallenge,mark:PitMark):PitWorldMark{
  const sim=reconstructRun(original.mode,original.inputs,original.launchQuality,mark.tick);
  return {...mark,x:sim.player.x,y:sim.player.y,s:sim.player.s};
}

export function comparePitRuns(original:DecodedGhostChallenge,result:DecodedGhostChallenge){
  const a=reconstructRun(original.mode,original.inputs,original.launchQuality);
  const b=reconstructRun(result.mode,result.inputs,result.launchQuality);
  const oldS=Math.min(a.track.finishS,a.player.s),newS=Math.min(b.track.finishS,b.player.s);
  return {oldS,newS,distanceDelta:newS-oldS,oldPosition:a.position,newPosition:b.position,
    oldTime:a.time,newTime:b.time,won:b.status==="finished"&&(b.arcade!==null||b.position===1),passedImpact:newS>oldS+.5};
}
