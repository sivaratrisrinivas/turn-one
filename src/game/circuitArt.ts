import type { TrackDef, TrackSample } from "./types.ts";
import { MATERIALS, shadeMaterial } from "./materials.ts";
import { trackToWorld } from "./tracks.ts";

export type VisualQuality = "low" | "balanced" | "high";
export interface RenderOptions {
  quality: VisualQuality;
  reducedMotion: boolean;
}
export const DEFAULT_RENDER_OPTIONS: RenderOptions = {
  quality: "high",
  reducedMotion: false,
};
export const QUALITY_DPR: Record<VisualQuality, number> = {
  low: 1,
  balanced: 1.5,
  high: 2,
};

type Point = { x: number; y: number };
interface Atlas {
  canvas: HTMLCanvasElement;
  track: TrackDef;
  quality: VisualQuality;
  x: number;
  y: number;
  w: number;
  h: number;
  edge: Path2D;
  chunk: number;
}
const atlasCache = new WeakMap<CanvasRenderingContext2D, Atlas>();

// Fixed screen-independent seed: all textures and track furniture stay attached to the world.
function noise(n: number): number {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function offset(s: TrackSample, d: number): Point {
  return { x: s.x - Math.sin(s.heading) * d, y: s.y + Math.cos(s.heading) * d };
}

// A closed ribbon follows both exact road edges in reverse sample order.
function ribbon(samples: TrackSample[], extra: number): Path2D {
  const p = new Path2D();
  samples.forEach((s, i) => {
    const q = offset(s, -(s.halfWidth + extra));
    if (i === 0) p.moveTo(q.x, q.y);
    else p.lineTo(q.x, q.y);
  });
  for (let i = samples.length - 1; i >= 0; i--) {
    const s = samples[i];
    const q = offset(s, s.halfWidth + extra);
    p.lineTo(q.x, q.y);
  }
  p.closePath();
  return p;
}

// A bright, limited arcade palette. The playable asphalt is the quietest surface;
// roadside colour supplies motion and location without masquerading as an obstacle.
interface Palette {ground:string;grass:string;shade:string;road:string;shoulder:string;mark:string;roof:string}
function palette(track: TrackDef): Palette {
  if(track.streetWalls)return {ground:"#698397",grass:"#8faeb3",shade:"#445f76",road:"#464d63",shoulder:"#c0c5b6",mark:"#fff7dd",roof:"#bb634b"};
  if(track.isWet)return {ground:"#317d80",grass:"#489c91",shade:"#205b68",road:"#475c78",shoulder:"#90ada8",mark:"#e4f6e7",roof:"#b36d4f"};
  if(track.id==="yas-marina-hairpin")return {ground:"#b68d50",grass:"#d0b16c",shade:"#9b733f",road:"#515560",shoulder:"#e9d19a",mark:"#fff6d9",roof:"#d27447"};
  return {ground:"#43804e",grass:"#6aab55",shade:"#2e6447",road:"#555962",shoulder:"#d2bb83",mark:"#fff4d2",roof:"#bb6748"};
}
export function arcadeGround(track:TrackDef):string{return palette(track).ground;}

function blockTree(ctx:CanvasRenderingContext2D,x:number,y:number,size:number,seed:number):void {
  // Original stepped sprites: a 9×9 canopy with four flat shades.
  const u=size/9;
  const colors=["#204c3a","#39794a","#72aa56","#a5ce69"];
  ctx.save();ctx.translate(x-size/2,y-size/2);
  ctx.fillStyle="rgba(16,42,36,.26)";ctx.fillRect(u*2,u*7,u*8,u*3);
  ctx.fillStyle="#315d44";ctx.fillRect(u*3,u*5,u*3,u*3);
  for(let row=0;row<7;row++){
    const lo=row===0||row===6?3:row===1||row===5?1:0;
    for(let col=lo;col<9-lo;col++){
      const shade= row>=5||col>=7?0:row>=3||col>=5?1: noise(seed+row*19+col)>0.76?3:2;
      ctx.fillStyle=colors[shade];ctx.fillRect(col*u,row*u,u,u);
    }
  }
  ctx.restore();
}
function drawTrackside(ctx:CanvasRenderingContext2D,track:TrackDef,detail:boolean,p:Palette,lo:number,hi:number):void {
  for(let s=Math.max(-48,Math.ceil(lo/12)*12);s<Math.min(track.finishS+90,hi);s+=12){
    const center=trackToWorld(track,s,0);
    for(const side of [-1,1]){
      const n=trackToWorld(track,s,side*(center.halfWidth+7.4));
      ctx.save();ctx.translate(n.x,n.y);ctx.rotate(n.heading);
      if(track.streetWalls){
        const w=9+Math.floor(noise(s*17+side)*5),h=7+Math.floor(noise(s*31+side)*3);
        // Strong blocky building silhouettes, flat cool shadows, original roof patterns.
        ctx.fillStyle=p.shade;ctx.fillRect(-w/2+1,-h/2+side*1.8,w+1.5,h+1.5);
        ctx.fillStyle=s%36===0?p.roof:"#e1c391";ctx.fillRect(-w/2,-h/2,w,h);
        ctx.fillStyle="#8c6251";ctx.fillRect(-w/2,-h/2,w,.45);
        ctx.fillStyle="#505e70";ctx.fillRect(-w/2+.6,-h/2+.6,w-1.2,1.3);
        ctx.fillStyle="#d0e0dd";
        for(let i=0;i<3;i++)ctx.fillRect(-w/2+1+i*2.1,-h/2+.8,1.2,.65);
        ctx.fillStyle="#788e9d";ctx.fillRect(-w/2+1,h/2-2.2,2.4,1.4);
        if(detail){ctx.fillStyle="#b8c6c2";ctx.fillRect(-w/2+1.2,h/2-2,2,.3);}
        ctx.fillStyle=p.shade;ctx.fillRect(-w/2,side*16-h/2,w+2,h+4);
        ctx.fillStyle=s%24===0?"#b9cad0":"#e0ad7d";ctx.fillRect(-w/2-.5,side*16-h/2-.5,w+1,h+3);
        ctx.fillStyle="#748994";ctx.fillRect(-w/2+.4,side*16-h/2+.4,w-.6,h+1);
      }else{
        const y=side*(4+noise(s*17+side)*5);
        // Small regularly spaced tree groups and geometric meadow patches give a speed reference.
        ctx.fillStyle=p.grass;ctx.fillRect(-5,side*11-3,10,6);
        ctx.fillStyle=p.shade;ctx.fillRect(-4,side*16-1,4,.6);
        for(let i=0;i<(detail?4:2);i++){
          const x=(noise(s*47+i*13+side)-.5)*11;
          const d=y+side*(i*6+noise(s*81+i)*3);
          blockTree(ctx,x,d,3.8+noise(s*7+i*11+side)*3.2,s*17+i*7+side);
        }
        if(detail&&s%36===0){
          ctx.fillStyle="#e6c879";ctx.fillRect(-3,side*7-.6,1.1,1.2);ctx.fillRect(1.2,side*8-.5,.8,.9);
        }
      }
      ctx.restore();
    }
  }
}
function stripePath(samples:TrackSample[],d:(sample:TrackSample)=>number):Path2D{
  const path=new Path2D();
  samples.forEach((s,i)=>{const q=offset(s,d(s));if(i===0)path.moveTo(q.x,q.y);else path.lineTo(q.x,q.y);});
  return path;
}
function drawTrackSurface(ctx:CanvasRenderingContext2D,track:TrackDef,quality:VisualQuality,samples:TrackSample[]):void{
  const last = samples.at(-1);
  if (!last) return;
  const p=palette(track),detail=quality!=="low",lo=samples[0].s,hi=last.s;
  const road=ribbon(samples,0),apron=ribbon(samples,track.streetWalls?2.8:4.1);
  ctx.save();
  ctx.fillStyle=p.grass;ctx.fill(ribbon(samples,55));
  drawTrackside(ctx,track,detail,p,lo,hi);
  ctx.fillStyle=p.shade;ctx.fill(ribbon(samples,track.streetWalls?3.4:4.8));
  ctx.fillStyle=p.shoulder;ctx.fill(apron);
  ctx.fillStyle="#2e3544";ctx.fill(ribbon(samples,.55));
  const material = track.isWet ? MATERIALS.wetAsphalt : MATERIALS.asphalt;
  ctx.fillStyle = shadeMaterial(p.road, material, [0,0,1], undefined, track.isWet);
  ctx.fill(road);
  // Road texture lives in the bounded atlas, not in the per-frame renderer.
  if (detail) {
    const normals = track.isWet ? [[-.185,-.2,.96],[-.14,-.14,.98],[.08,.12,1]] : [[-.12,-.12,1],[.08,.12,1],[.28,.18,.95]];
    const shades = normals.map(([x,y,z]) =>
      shadeMaterial(p.road, material, [x,y,z], undefined, track.isWet));
    ctx.save();ctx.clip(road);
    ctx.globalAlpha = track.isWet ? .26 : .21;
    for (let s=Math.ceil(lo/6)*6;s<hi;s+=6) {
      const center=trackToWorld(track,s,0);
      for (const side of [-1,1]) {
        const pt=trackToWorld(track,s,side*(center.halfWidth*(.14+noise(s*9+side)*.67)));
        ctx.save();ctx.translate(pt.x,pt.y);ctx.rotate(pt.heading);
        ctx.fillStyle=shades[Math.floor(noise(s*23+side)*shades.length)];
        ctx.fillRect(-1.6, -.2, track.isWet?6.2:1.4, track.isWet?1.25:.36);
        ctx.restore();
      }
    }
    ctx.restore();
  }
  // Original three-lane highway markings. Paint only, never collision boundaries.
  for(const side of [-1,1]){
    ctx.strokeStyle=p.mark;ctx.lineWidth=.6;ctx.setLineDash([3.2,5.5]);
    ctx.stroke(stripePath(samples,s=>side*s.halfWidth/3));
  }
  ctx.setLineDash([]);
  // Continuous road edge. Alternating red/cream stripes only at turns.
  for(const side of [-1,1]){
    ctx.strokeStyle="#f8ebc9";ctx.lineWidth=.48;
    ctx.stroke(stripePath(samples,s=>side*(s.halfWidth+.16)));
  }
  const kerbRed=shadeMaterial("#d04f43",MATERIALS.curb,[0,0,1]);
  const kerbCream=shadeMaterial("#fff0ca",MATERIALS.curb,[0,0,1]);
  for(let i=0;i<samples.length-4;i+=4){
    const a=samples[i],b=samples[i+4];
    if(Math.abs(a.curvature)<.0028)continue;
    ctx.strokeStyle=(i/4)%2===0?kerbRed:kerbCream;ctx.lineWidth=.92;
    for(const side of [-1,1]){
      const q=offset(a,side*(a.halfWidth+.65)),r=offset(b,side*(b.halfWidth+.65));
      ctx.beginPath();ctx.moveTo(q.x,q.y);ctx.lineTo(r.x,r.y);ctx.stroke();
    }
  }
  if(track.streetWalls){
    for(const side of [-1,1]){
      const path=stripePath(samples,s=>side*(s.halfWidth+.95));
      ctx.strokeStyle="#303848";ctx.lineWidth=1.8;ctx.stroke(path);
      ctx.strokeStyle="#e4dcbd";ctx.lineWidth=1.15;ctx.stroke(path);
      ctx.strokeStyle="#b76b49";ctx.lineWidth=.38;ctx.setLineDash([2.5,2.5]);ctx.stroke(path);ctx.setLineDash([]);
    }
  }else{
    // Guardposts and short striping scroll past the car as a clear speed cue.
    for(let s=Math.max(-25,Math.ceil((lo+25)/7)*7-25);s<Math.min(track.finishS+70,hi);s+=7){
      const w=trackToWorld(track,s,0).halfWidth;
      for(const side of [-1,1]){
        const q=trackToWorld(track,s,side*(w+2.8));
        ctx.save();ctx.translate(q.x,q.y);ctx.rotate(q.heading);
        ctx.fillStyle="#7f6848";ctx.fillRect(-.35,-.32,.9,.8);
        ctx.fillStyle="#fff1cf";ctx.fillRect(-.4,-.35,.65,.65);
        ctx.fillStyle="#d15b45";ctx.fillRect(-.24,-.24,.25,.42);ctx.restore();
      }
    }
  }
  // A bright, striped puddle edge identifies the legacy low-grip patch.
  if(track.oilPatch){
    const o=track.oilPatch;
    const mid=trackToWorld(track,(o.startS+o.endS)/2,o.dCenter);
    const len=o.endS-o.startS;
    ctx.save();ctx.translate(mid.x,mid.y);ctx.rotate(mid.heading);
    ctx.fillStyle="#28374c";ctx.fillRect(-len/2,-o.halfWidth,len,2*o.halfWidth);
    ctx.fillStyle="#647ca3";ctx.fillRect(-len*.38,-o.halfWidth*.65,len*.7,o.halfWidth*.35);
    ctx.fillStyle="#27314a";ctx.fillRect(-len*.36,o.halfWidth*.15,len*.6,o.halfWidth*.5);
    ctx.strokeStyle="#ad9ac1";ctx.lineWidth=.21;ctx.setLineDash([1,.7]);ctx.strokeRect(-len/2,-o.halfWidth,len,2*o.halfWidth);ctx.restore();
  }
  ctx.restore();
}

// Semantically important lettering and the finish remain crisp at every preset.
function drawTrackLabels(ctx: CanvasRenderingContext2D, track: TrackDef): void {
  ctx.save();
  // Illuminated pit-wall braking distance boards (150M / 100M / 50M)
  const boards = (track.sectors??[{apexS:track.apexS}]).flatMap(sector=>[150,100,50].map(distance=>({s:sector.apexS-distance,label:`${distance}M`})));
  for(const [index,sector] of (track.sectors??[]).entries()){
    if(!index)continue;
    const p=trackToWorld(track,sector.startS,0);
    ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.heading);
    ctx.strokeStyle="rgba(56,189,248,.72)";ctx.lineWidth=.22;ctx.setLineDash([.8,.55]);
    ctx.beginPath();ctx.moveTo(0,-p.halfWidth);ctx.lineTo(0,p.halfWidth);ctx.stroke();ctx.setLineDash([]);
    ctx.rotate(-p.heading);ctx.fillStyle="#101922";ctx.fillRect(-4.4,-2.8,8.8,1.8);
    ctx.fillStyle="#7dd3fc";ctx.font="bold 1.1px monospace";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText(`TURN ${index+1}/${track.sectors?.length??1}`,0,-1.9);ctx.restore();
  }
  for (const b of boards) {
    if (b.s < 20) continue;
    const hw = trackToWorld(track, b.s, 0).halfWidth;
    const w = trackToWorld(track, b.s, -(hw + 2.65));
    ctx.save();
    ctx.translate(w.x, w.y);
    ctx.fillStyle = "#161a22";
    ctx.strokeStyle = "rgba(255, 176, 32, 0.55)";
    ctx.lineWidth = 0.16;
    ctx.fillRect(-2.1, -0.95, 4.2, 1.9);
    ctx.strokeRect(-2.1, -0.95, 4.2, 1.9);
    ctx.fillStyle = "#ffb020";
    ctx.font = "bold 1.15px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(b.label, 0, 0.08);
    ctx.restore();
  }

  // Checkered finish gantry line
  const fin = trackToWorld(track, track.finishS, 0);
  const squares = 16;
  const sqW = (fin.halfWidth * 2) / squares;
  ctx.save();
  ctx.translate(fin.x, fin.y);
  ctx.rotate(fin.heading + Math.PI / 2);
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < squares; col++) {
      ctx.fillStyle = (row + col) % 2 === 0 ? "#E8EBF0" : "#0B0D10";
      ctx.fillRect(-fin.halfWidth + col * sqW, -1.1 + row * 1.1, sqW, 1.1);
    }
  }
  ctx.restore();
  ctx.restore();
}

// One bounded, track-local atlas per destination canvas. No growing cache across Gauntlet sectors.
export function drawCircuit(
  ctx: CanvasRenderingContext2D,
  track: TrackDef,
  quality: VisualQuality,
  focusS=0,
): void {
  const long=(track.sectors?.length??0)>3;
  const chunk=long?Math.floor(Math.max(0,focusS)/450):0;
  let a = atlasCache.get(ctx);
  if (!a || a.track !== track || a.quality !== quality || a.chunk!==chunk) {
    // Render only a padded stretch of the long course; one atlas per canvas,
    // no 4.5km texture or growing memory as the player advances.
    const samples=long?track.samples.filter(s=>s.s>=chunk*450-180&&s.s<=(chunk+1)*450+180):track.samples;
    const margin = 82;
    const x = Math.min(...samples.map((s) => s.x)) - margin;
    const y = Math.min(...samples.map((s) => s.y)) - margin;
    const w = Math.max(...samples.map((s) => s.x)) + margin - x;
    const h = Math.max(...samples.map((s) => s.y)) + margin - y;
    // Cap the backing store by preset, independent of device pixel ratio.
    const desired = long?(quality==="high"?2.6:quality==="balanced"?2:1.4):quality === "high" ? 6 : quality === "balanced" ? 4 : 2.8;
    const cap =
      quality === "high"
        ? 3_145_728
        : quality === "balanced"
          ? 1_800_000
          : 900_000;
    const p = Math.min(
      desired,
      4096 / Math.max(w, h),
      Math.sqrt(cap / (w * h)),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(w * p));
    canvas.height = Math.max(1, Math.floor(h * p));
    const c = canvas.getContext("2d", { alpha: false });
    if (!c) return;
    c.fillStyle = arcadeGround(track);
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.setTransform(
      canvas.width / w,
      0,
      0,
      canvas.height / h,
      (-x * canvas.width) / w,
      (-y * canvas.height) / h,
    );
    drawTrackSurface(c, track, quality,samples);
    const edge = new Path2D();
    for (const side of [-1, 1])
      samples.forEach((s, i) => {
        const p = offset(s, side * s.halfWidth);
        if (!i) edge.moveTo(p.x, p.y);
        else edge.lineTo(p.x, p.y);
      });
    a = { canvas, track, quality, x, y, w, h, edge,chunk };
    atlasCache.set(ctx, a);
  }
  // Crop before drawing: no sampling or compositing of hundreds of invisible metres.
  const m = ctx.getTransform();
  const left = Math.max(a.x, -m.e / m.a),
    top = Math.max(a.y, -m.f / m.d);
  const right = Math.min(a.x + a.w, (ctx.canvas.width - m.e) / m.a),
    bottom = Math.min(a.y + a.h, (ctx.canvas.height - m.f) / m.d);
  if (right > left && bottom > top) {
    const sx = a.canvas.width / a.w,
      sy = a.canvas.height / a.h;
    ctx.save();ctx.imageSmoothingEnabled=false;
    ctx.drawImage(
      a.canvas,
      (left - a.x) * sx,
      (top - a.y) * sy,
      (right - left) * sx,
      (bottom - top) * sy,
      left,
      top,
      right - left,
      bottom - top,
    );
    ctx.restore();
  }
  ctx.save();
  ctx.strokeStyle = "rgba(222,234,235,.86)";
  ctx.lineWidth = 0.24;
  ctx.stroke(a.edge);
  ctx.restore();
  drawTrackLabels(ctx, track);
}
