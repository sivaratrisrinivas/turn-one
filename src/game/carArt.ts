import { MATERIALS, keyLight, shadeMaterial } from "./materials.ts";
import type { Archetype } from "./types.ts";

interface Sprite {canvas: HTMLCanvasElement; x:number; y:number; w:number; h:number}
const sprites=new Map<string,Sprite>();
const PALETTE:Record<Archetype,string>={
  "early-braker":"#ecb548",
  "inside-divebomber":"#ef8b42",
  "late-apex-weaver":"#35c9e4",
  "spinout-hazard":"#cc71c9",
  "clean-leader":"#91cf58",
};
function sprite(archetype:Archetype|"player"|"traffic",heading:number,wet:boolean):Sprite{
  // 12 light directions, 7 cars, 2 weather palettes: a bounded cache of 168 tiny sprites.
  const angle = Math.round(heading/(Math.PI/6));
  const bucket = (angle%12+12)%12;
  const key = `${archetype}:${bucket}:${wet}`;
  const old=sprites.get(key);if(old)return old;
  // Original pixel artwork: 23×12 cells at five pixels per world metre.
  const canvas=document.createElement("canvas");canvas.width=23;canvas.height=12;
  const c=canvas.getContext("2d");
  if(c){
    const player=archetype==="player",body=player?"#ee4c3b":archetype==="traffic"?"#a8aeb9":PALETTE[archetype];
    const light = keyLight(bucket*Math.PI/6);
    const shade = (base:string, material: keyof typeof MATERIALS, normal: readonly [number,number,number]) => shadeMaterial(base,MATERIALS[material],normal,light,wet);
    const ink = shade("#182637","rubber",[0,0,1]);
    const glass = shade("#25465d","glass",[.45,0,.9]);
    const gleam = shade("#678ca1","glass",[light[0]*.45,light[1]*.45,.92]);
    const trim = player?"#fff2c9":"#e6efbf";
    // Stepped silhouette, wheels and shadow-side body. Nose is +x.
    c.fillStyle=ink;
    c.fillRect(1,2,21,8);c.fillRect(3,1,16,10);
    c.fillRect(4,0,4,2);c.fillRect(15,0,4,2);c.fillRect(4,10,4,2);c.fillRect(15,10,4,2);
    c.fillStyle=shade(body,"paint",[0,0,1]);
    c.fillRect(2,3,19,6);c.fillRect(4,2,14,8);c.fillRect(20,4,2,4);
    c.fillStyle=shade(body,"paint",[0,-.7,.7]);c.fillRect(4,2,14,1);c.fillRect(2,3,2,1);c.fillRect(18,3,3,1);
    c.fillStyle=shade(body,"paint",[0,.7,.7]);c.fillRect(4,9,14,1);c.fillRect(2,8,2,1);c.fillRect(18,8,3,1);
    c.fillStyle=shade(body,"paint",[-.42,0,.91]);c.fillRect(2,4,4,4);
    c.fillStyle=shade(body,"paint",[.42,0,.91]);c.fillRect(16,4,5,4);
    // Metal hubs catch a tight rim highlight; rubber is rough and stays dark.
    c.fillStyle=shade("#9ca7b4","steel",[0,-.4,.92]);
    c.fillRect(5,0,2,1);c.fillRect(16,0,2,1);c.fillRect(5,11,2,1);c.fillRect(16,11,2,1);
    // Windshield and rear glass distinguish the car orientation.
    c.fillStyle=glass;c.fillRect(12,3,4,6);c.fillRect(7,3,2,6);
    c.fillStyle=gleam;c.fillRect(15,3,1,6);c.fillRect(12,3,3,1);
    c.fillStyle=shade("#a3cbd5","glass",[light[0]*.35,light[1]*.35,.94]);c.fillRect(15,4,1,3);
    c.fillStyle=trim;c.fillRect(16,5,5,2);c.fillRect(2,5,4,2);
    c.fillStyle=player?"#fff2c9":"#f5e0a0";c.fillRect(19,3,2,1);c.fillRect(19,8,2,1);
    c.fillStyle=ink;c.fillRect(1,3,1,6);
    c.fillStyle="#dd473c";c.fillRect(2,3,1,2);c.fillRect(2,7,1,2);
    if(player){c.fillStyle="#fff1cc";c.fillRect(9,4,3,4);c.fillStyle=shade(body,"paint",[0,0,1]);c.fillRect(10,5,1,2);}
    else{c.fillStyle=trim;c.fillRect(9,5,3,2);}
  }
  const s={canvas,x:-2.3,y:-1.2,w:4.6,h:2.4};sprites.set(key,s);return s;
}
export function drawCarBody(ctx:CanvasRenderingContext2D,archetype:Archetype|"player"|"traffic",heading:number,braking:boolean,boost:boolean,wet:boolean):void{
  const s=sprite(archetype,heading,wet);ctx.save();ctx.imageSmoothingEnabled=false;ctx.drawImage(s.canvas,s.x,s.y,s.w,s.h);
  if(boost){ctx.fillStyle="#ffe273";ctx.fillRect(-2.3,-.4,.4,.8);}
  if(braking){
    ctx.fillStyle="#ff3528";ctx.fillRect(-2.1,-.6,.4,.4);ctx.fillRect(-2.1,.2,.4,.4);
    ctx.fillStyle="#fff1c1";ctx.fillRect(-2.1,-.5,.2,.2);ctx.fillRect(-2.1,.3,.2,.2);
  }
  ctx.restore();
}
export function drawContactShadow(ctx:CanvasRenderingContext2D,x:number,y:number,heading:number):void{
  ctx.save();ctx.translate(x+.23,y+.28);ctx.rotate(heading);
  ctx.fillStyle="rgba(17,28,37,.38)";ctx.fillRect(-2.1,-1.07,4.2,2.14);
  ctx.restore();
}
export function drawCarLights(ctx:CanvasRenderingContext2D,x:number,y:number,heading:number,braking:boolean,wet:boolean):void{
  // Daylight-inspired arcade presentation has no giant headlight cones.
  // Only a concise red brake reflection on wet asphalt, below road clues and cars.
  if(!braking||!wet)return;
  ctx.save();ctx.translate(x,y);ctx.rotate(heading);
  ctx.fillStyle="rgba(254,82,59,.28)";ctx.fillRect(-3.1,-.8,1.2,1.6);
  ctx.fillStyle="rgba(254,82,59,.13)";ctx.fillRect(-3.8,-.5,.7,1);ctx.restore();
}
