// Metallic-roughness microfacet lighting, baked into 2D art.
// GGX distribution, Smith masking and Schlick Fresnel use a fixed overhead view.
type Vec3 = readonly [number, number, number];
export type Material = { metallic: number; roughness: number; ior: number };

export const MATERIALS = {
  paint: {metallic: .22, roughness: .36, ior: 1.5},
  glass: {metallic: 0, roughness: .20, ior: 1.52},
  rubber: {metallic: 0, roughness: .92, ior: 1.48},
  steel: {metallic: .84, roughness: .32, ior: 1.5},
  asphalt: {metallic: 0, roughness: .94, ior: 1.55},
  wetAsphalt: {metallic: 0, roughness: .25, ior: 1.33},
  curb: {metallic: 0, roughness: .78, ior: 1.5},
} satisfies Record<string, Material>;

const saturate = (x: number) => Math.max(0, Math.min(1, x));
const dot = (a: Vec3, b: Vec3) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
function unit([x,y,z]: Vec3): Vec3 {
  const length = Math.hypot(x,y,z) || 1;
  return [x/length,y/length,z/length];
}

export function keyLight(heading = 0): Vec3 {
  const x = -.4, y = -.43;
  return unit([x*Math.cos(heading)+y*Math.sin(heading), -x*Math.sin(heading)+y*Math.cos(heading), .82]);
}

const decodeSrgb = (x: number) => x <= .04045 ? x/12.92 : ((x+.055)/1.055)**2.4;
const encodeSrgb = (x: number) => x <= .0031308 ? 12.92*x : 1.055*x**(1/2.4)-.055;

export function fresnel(f0: number, cosine: number): number {
  return f0 + (1-f0)*(1-saturate(cosine))**5;
}

export function ggx(roughness: number, nDotH: number): number {
  const a2 = Math.max(.045, roughness)**4;
  return a2 / (Math.PI * (nDotH*nDotH*(a2-1)+1)**2);
}

export function shadeMaterial(hex: string, material: Material, normal: Vec3, light = keyLight(), wet = false): string {
  const n = unit(normal);
  const h = unit([light[0],light[1],light[2]+1]);
  const nl = saturate(dot(n,light));
  const nv = Math.max(.001,n[2]);
  const nh = saturate(dot(n,h));
  const vh = saturate(h[2]);
  const k = (material.roughness+1)**2/8;
  const mask = (x: number) => x/(x*(1-k)+k);
  const specular = ggx(material.roughness,nh)*mask(nl)*mask(nv)/Math.max(.001,4*nl*nv);
  const dielectric = ((material.ior-1)/(material.ior+1))**2;
  const rgb = [1,3,5].map(offset=>decodeSrgb(parseInt(hex.slice(offset,offset+2),16)/255));
  const lit = rgb.map((base,i)=>{
    const f0 = dielectric*(1-material.metallic)+base*material.metallic;
    const f = fresnel(f0,vh);
    const diffuse = base*(1-material.metallic)*(1-f)/Math.PI;
    // Approximate diffuse sky bounce and broad environmental reflection, not ray tracing.
    const sky = (wet ? [.75,.89,1.06] : [.97,1.02,1.05])[i];
    const ambient = sky*(base*.61*(1-material.metallic)+f0*.45);
    const linear = ambient + (diffuse+specular*f)*nl*2.4;
    const mapped = linear/(1+.22*linear);
    return Math.round(saturate(encodeSrgb(mapped))*255);
  });
  return `rgb(${lit.join(",")})`;
}
