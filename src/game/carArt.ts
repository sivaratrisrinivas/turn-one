import type { Archetype } from "./types.ts";

// Small premultiplied-alpha artwork, generated once from the existing palette.
// Sprites are world-sized; no per-frame canvas creation, blur filter, or shadowBlur.
interface Sprite {
  canvas: HTMLCanvasElement;
  x: number;
  y: number;
  w: number;
  h: number;
}
function bake(
  x: number,
  y: number,
  w: number,
  h: number,
  ppm: number,
  paint: (c: CanvasRenderingContext2D) => void,
): Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(w * ppm);
  canvas.height = Math.ceil(h * ppm);
  const c = canvas.getContext("2d");
  if (c) {
    c.setTransform(ppm, 0, 0, ppm, -x * ppm, -y * ppm);
    paint(c);
  }
  return { canvas, x, y, w: canvas.width / ppm, h: canvas.height / ppm };
}
function stamp(ctx: CanvasRenderingContext2D, s: Sprite): void {
  ctx.drawImage(s.canvas, s.x, s.y, s.w, s.h);
}

const lightSprites = new Map<string, Sprite>();
function headlight(player: boolean, wet: boolean): Sprite {
  const key = `${player}:${wet}`;
  const old = lightSprites.get(key);
  if (old) return old;
  const len = player ? 24 : 13.5,
    half = player ? 5.6 : 3.2;
  const s = bake(1.5, -half - 1, len + 1.5, 2 * half + 2, 5, (c) => {
    // A pair of feathered beam lobes. Distance falloff is a hand-tuned inverse-square-like curve.
    const rgb = player ? "205,236,255" : "255,232,197";
    for (const side of [-1, 1]) {
      c.save();
      c.translate(1.9, side * 0.56);
      c.beginPath();
      c.moveTo(0, -0.25);
      c.bezierCurveTo(len * 0.21, -1.1, len * 0.7, -half, len, -half * 0.6);
      c.lineTo(len, half * 0.6);
      c.bezierCurveTo(len * 0.7, half, len * 0.21, 1.1, 0, 0.25);
      c.closePath();
      c.clip();
      const g = c.createRadialGradient(0, 0, 0.2, 0, 0, len);
      for (const [stop, alpha] of [
        [0, player ? 0.3 : 0.21],
        [0.18, 0.15],
        [0.4, 0.065],
        [0.7, 0.018],
        [1, 0],
      ])
        g.addColorStop(stop, `rgba(${rgb},${alpha})`);
      c.fillStyle = g;
      c.fillRect(0, -half, len, half * 2);
      if (wet) {
        const reflection = c.createLinearGradient(0, 0, len * 0.7, 0);
        reflection.addColorStop(0, `rgba(${rgb},.22)`);
        reflection.addColorStop(1, `rgba(${rgb},0)`);
        c.fillStyle = reflection;
        c.beginPath();
        c.ellipse(len * 0.22, 0, len * 0.25, 0.32, 0, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    }
  });
  lightSprites.set(key, s);
  return s;
}
function brakeGlow(wet: boolean): Sprite {
  const key = `brake:${wet}`;
  const old = lightSprites.get(key);
  if (old) return old;
  const s = bake(-10, -6, 12, 12, 5, (c) => {
    const g = c.createRadialGradient(-2.4, 0, 0.1, -4, 0, 6);
    g.addColorStop(0, "rgba(255,61,58,.52)");
    g.addColorStop(0.24, "rgba(255,45,52,.25)");
    g.addColorStop(0.55, "rgba(255,45,52,.07)");
    g.addColorStop(1, "rgba(255,45,52,0)");
    c.fillStyle = g;
    c.fillRect(-10, -6, 12, 12);
    if (wet) {
      const r = c.createLinearGradient(-2.4, 0, -10, 0);
      r.addColorStop(0, "rgba(255,83,71,.34)");
      r.addColorStop(1, "rgba(255,83,71,0)");
      c.fillStyle = r;
      c.beginPath();
      c.ellipse(-5.8, 0, 3.5, 0.75, 0, 0, Math.PI * 2);
      c.fill();
    }
  });
  lightSprites.set(key, s);
  return s;
}
export function drawCarLights(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  heading: number,
  braking: boolean,
  player: boolean,
  wet: boolean,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  stamp(ctx, headlight(player, wet));
  if (braking) stamp(ctx, brakeGlow(wet));
  ctx.restore();
}

let contact: Sprite | undefined;
export function drawContactShadow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  heading: number,
): void {
  contact ??= bake(-3.5, -2.2, 7, 4.4, 12, (c) => {
    c.save();
    c.scale(1.6, 1);
    const g = c.createRadialGradient(0.1, 0.18, 0.18, 0.1, 0.18, 1.95);
    g.addColorStop(0, "rgba(2,6,10,.76)");
    g.addColorStop(0.65, "rgba(2,6,10,.49)");
    g.addColorStop(1, "rgba(2,6,10,0)");
    c.fillStyle = g;
    c.fillRect(-2.2, -2.2, 4.4, 4.4);
    c.restore();
  });
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  stamp(ctx, contact);
  ctx.restore();
}

const bodySprites = new Map<string, Sprite>();
function mix(hex: string, to: number, t: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgb(${[(value >> 16) & 255, (value >> 8) & 255, value & 255].map((c) => Math.round(c + (to - c) * t)).join(",")})`;
}
function carSprite(
  body: string,
  accent: string,
  archetype: Archetype | "player",
  boost: boolean,
): Sprite {
  const key = [body, accent, archetype, boost].join(":");
  const old = bodySprites.get(key);
  if (old) return old;
  const s = bake(-2.65, -1.45, 5.3, 2.9, 26, (c) => {
    const wing = boost ? "#fde047" : accent;
    // Dark rubber with a satin shoulder, hub and tire contact edge.
    for (const x of [0.82, -1.78])
      for (const side of [-1, 1]) {
        const y = side === -1 ? -1.26 : 0.78;
        const tire = c.createLinearGradient(0, y, 0, y + 0.48);
        tire.addColorStop(0, "#080d11");
        tire.addColorStop(0.3, "#39434a");
        tire.addColorStop(0.68, "#131b20");
        tire.addColorStop(1, "#06090d");
        c.fillStyle = tire;
        c.beginPath();
        c.roundRect(x, y, 1.06, 0.48, 0.065);
        c.fill();
        c.fillStyle = "#6c7680";
        c.fillRect(x + 0.14, y + 0.19, 0.16, 0.1);
      }
    // Suspension wishbones and graphite floor.
    c.strokeStyle = "#63717a";
    c.lineWidth = 0.09;
    for (const x of [1.1, -1.28])
      for (const side of [-1, 1]) {
        c.beginPath();
        c.moveTo(x - 0.25, side * 0.5);
        c.lineTo(x + 0.3, side * 0.99);
        c.lineTo(x + 0.55, side * 0.45);
        c.stroke();
      }
    c.fillStyle = "#101920";
    c.beginPath();
    c.roundRect(-1.85, -0.97, 2.7, 1.94, 0.13);
    c.fill();
    // Lacquered bodywork; a bright narrow specular strip over broad diffuse form shading.
    const paint = c.createLinearGradient(0, -1, 0, 1);
    paint.addColorStop(0, mix(body, 0, 0.42));
    paint.addColorStop(0.16, mix(body, 255, 0.16));
    paint.addColorStop(0.32, mix(body, 255, 0.5));
    paint.addColorStop(0.4, body);
    paint.addColorStop(0.69, mix(body, 0, 0.12));
    paint.addColorStop(1, mix(body, 0, 0.48));
    c.fillStyle = paint;
    c.beginPath();
    c.moveTo(2.26, 0);
    c.quadraticCurveTo(1.7, -0.27, 1.12, -0.42);
    c.lineTo(0.49, -0.89);
    c.quadraticCurveTo(-0.15, -1, -1.15, -0.88);
    c.lineTo(-2.05, -0.52);
    c.lineTo(-2.05, 0.52);
    c.lineTo(-1.15, 0.88);
    c.quadraticCurveTo(-0.15, 1, 0.49, 0.89);
    c.lineTo(1.12, 0.42);
    c.quadraticCurveTo(1.7, 0.27, 2.26, 0);
    c.closePath();
    c.fill();
    c.strokeStyle = mix(body, 255, 0.38);
    c.lineWidth = 0.075;
    c.stroke();
    // Carbon air intakes and sidepod highlight.
    for (const side of [-1, 1]) {
      c.fillStyle = "#142029";
      c.beginPath();
      c.roundRect(-0.72, side * 0.75 - 0.12, 1.15, 0.24, 0.08);
      c.fill();
      c.strokeStyle = "rgba(255,255,255,.32)";
      c.lineWidth = 0.045;
      c.beginPath();
      c.moveTo(-1.1, side * 0.84);
      c.lineTo(0.36, side * 0.86);
      c.stroke();
      c.fillStyle = "rgba(6,11,15,.55)";
      c.fillRect(-1.14, side * 0.45 - 0.08, 0.35, 0.16);
    }
    // Front and rear wings, a compact nose stripe, and the cockpit halo.
    c.fillStyle = "#111b22";
    c.fillRect(1.74, -1.18, 0.56, 2.36);
    c.fillStyle = wing;
    c.fillRect(1.87, -1.09, 0.32, 2.18);
    c.fillStyle = "rgba(255,255,255,.57)";
    c.fillRect(2.13, -1.02, 0.07, 2.04);
    c.fillStyle =
      archetype === "inside-divebomber" || archetype === "spinout-hazard"
        ? "#ffb020"
        : accent;
    c.fillRect(0.88, -0.14, 1.0, 0.28);
    if (archetype === "spinout-hazard") c.fillRect(-1.5, -0.74, 0.28, 1.48);
    c.fillStyle = "#0b121a";
    c.beginPath();
    c.ellipse(-0.18, 0, 0.68, 0.39, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "#8296a0";
    c.lineWidth = 0.08;
    c.stroke();
    c.fillStyle = "#b7c7cd";
    c.beginPath();
    c.arc(-0.38, -0.03, 0.18, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "#34444e";
    c.lineWidth = 0.085;
    c.beginPath();
    c.moveTo(0.46, 0);
    c.lineTo(-0.55, 0);
    c.stroke();
    c.fillStyle = "#0b1117";
    c.fillRect(-2.34, -1.06, 0.48, 2.12);
    c.fillStyle = "#50646d";
    c.fillRect(-2.06, -1.03, 0.11, 2.06);
    // Light housings retain conspicuous points at distant zoom.
    c.fillStyle = "#edfaff";
    c.fillRect(1.95, -0.91, 0.13, 0.3);
    c.fillRect(1.95, 0.61, 0.13, 0.3);
    c.fillStyle = "#a83439";
    c.fillRect(-2.42, -0.29, 0.14, 0.58);
    if (archetype === "player") {
      c.strokeStyle = "#ff783c";
      c.lineWidth = 0.13;
      c.beginPath();
      c.moveTo(-1.85, -0.87);
      c.lineTo(0.44, -0.98);
      c.moveTo(-1.85, 0.87);
      c.lineTo(0.44, 0.98);
      c.stroke();
    }
  });
  bodySprites.set(key, s);
  return s;
}

export function drawCarBody(
  ctx: CanvasRenderingContext2D,
  body: string,
  accent: string,
  archetype: Archetype | "player",
  braking: boolean,
  boost: boolean,
  light: number,
): void {
  stamp(ctx, carSprite(body, accent, archetype, boost));
  // Brightness changes as the car moves under the alternating track fixtures.
  ctx.fillStyle = `rgba(211,235,250,${0.1 * light})`;
  ctx.beginPath();
  ctx.ellipse(0.25, -0.32, 0.98, 0.23, 0, 0, Math.PI * 2);
  ctx.fill();
  if (braking) {
    ctx.fillStyle = "#ff383f";
    ctx.fillRect(-2.43, -0.82, 0.16, 1.64);
    ctx.fillStyle = "#ffd7d0";
    ctx.fillRect(-2.44, -0.52, 0.08, 1.04);
  }
}
