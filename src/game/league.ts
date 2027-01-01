import type { Archetype, GameMode, TrackId } from "./types.ts";

export interface LeagueChapter {
  title: string;
  trackId: TrackId;
  rival: string;
  focus: Archetype | null;
  rivalId: number | null;
  lesson: string;
}

export const LEAGUE_CHAPTERS: readonly LeagueChapter[] = [
  { title: "The Brake Checker", trackId: "monza-t1", rival: "#15 · The Brake Checker", rivalId: 15, focus: "early-braker", lesson: "Watch the brake lights. The car ahead slows sooner than you expect." },
  { title: "The Diver", trackId: "monaco-sainte-devote", rival: "#13 · The Diver", rivalId: 13, focus: "inside-divebomber", lesson: "An open inside lane may disappear. Wait until you have room to pass." },
  { title: "The Weaver", trackId: "suzuka-esses", rival: "#11 · The Weaver", rivalId: 11, focus: "late-apex-weaver", lesson: "Don't assume a rival stays in its lane as the corner ends." },
  { title: "The Wild Card", trackId: "singapore-wet", rival: "#8 · The Wild Card", rivalId: 8, focus: "spinout-hazard", lesson: "On wet roads, anticipate the spin and leave more space." },
  { title: "The Night Final", trackId: "las-vegas-strip", rival: "All four rival styles", rivalId: null, focus: null, lesson: "Put everything together. Three turns, all rival styles, one clean first-place finish." },
];

export const LEAGUE_RIVALS: Readonly<Record<number, Archetype>> = Object.fromEntries(
  LEAGUE_CHAPTERS.flatMap(chapter => chapter.rivalId !== null && chapter.focus ? [[chapter.rivalId, chapter.focus]] : [])
);

export function getLeagueMode(chapter: number): Extract<GameMode,{kind:"league"}> | null {
  if (!Number.isInteger(chapter) || chapter<0 || chapter>=LEAGUE_CHAPTERS.length) return null;
  const level=LEAGUE_CHAPTERS[chapter];
  return {kind:"league",chapter,trackId:level.trackId,label:level.title,seed:`rival-league-${chapter}-v1`};
}

export interface LeagueWin { attempts: number; time: number }
export type LeagueProgress = Record<number,LeagueWin>;

export function canEnterLeague(progress: LeagueProgress, chapter: number): boolean {
  return !!getLeagueMode(chapter) && (chapter===0 || LEAGUE_CHAPTERS.slice(0,chapter).every((_,i)=>Boolean(progress[i])));
}
export function leagueWin(progress: LeagueProgress, chapter: number, attempts: number, time: number): LeagueProgress {
  if(!canEnterLeague(progress,chapter)||!Number.isInteger(attempts)||attempts<1||attempts>6||!Number.isFinite(time)||time<=0)return progress;
  const old=progress[chapter];
  if(old && (old.attempts<attempts || (old.attempts===attempts && old.time<=time)))return progress;
  return {...progress,[chapter]:{attempts,time}};
}

const KEY="turn-one-rival-league-v1";
export function loadLeagueProgress():LeagueProgress{
  if(typeof window==="undefined")return {};
  try{
    const raw=JSON.parse(localStorage.getItem(KEY)??"{}") as Record<string,unknown>;
    let safe:LeagueProgress={};
    for(let i=0;i<LEAGUE_CHAPTERS.length;i++){
      const v=raw?.[String(i)];
      if(typeof v!=="object"||v===null||!("attempts" in v)||!("time" in v)||typeof v.attempts!=="number"||typeof v.time!=="number")break;
      safe=leagueWin(safe,i,v.attempts,v.time);
      if(!safe[i])break;
    }
    return safe;
  }catch{return {};}
}
export function saveLeagueProgress(progress:LeagueProgress):void{
  try{localStorage.setItem(KEY,JSON.stringify(progress));}catch{}
}
