// Run node tools/bake.cjs to regenerate art/mountain.bin. No dependencies.
// Layout: elevation and shade, strip indices, dot texture, crown samples, trees.
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const mix = (a,b,k) => a+(b-a)*k;
const clamp = x => Math.min(1,Math.max(0,x));
const smooth = x => x*x*(3-2*x);
const {abs, sin, cos, exp, floor, sqrt} = Math;

function generator(seed) {
  return () => ((seed = Math.imul(1664525,seed)+1013904223 >>> 0) / 4294967296);
}
const random = generator(3487);
const values = Float32Array.from({length:65536}, () => random()*2-1);
const cell = (x,y) => values[(x&255)+((y&255)<<8)];
function noise(x,y) {
  const a=floor(x), b=floor(y), i=smooth(x-a), j=smooth(y-b);
  return mix(mix(cell(a,b),cell(a+1,b),i),mix(cell(a,b+1),cell(a+1,b+1),i),j);
}

// A warped ridgeline and foothills, with finer branching ridges on the slopes.
function elevation(x,y) {
  const g = noise(4*x+32,4*y+17), f = noise(9*x,9*y);
  const u=x+.074*g+.024*f, v=y+.085*noise(4*y,4*x)+.017*f;
  function peak(cx,cy,w,d,k) {
    const a=(u-cx)/w,b=(v-cy)/d;
    return k*exp(-1.35*sqrt(a*a+b*b+.0005));
  }
  let h=peak(-.075,-.115,.39,.45,1.04)+peak(.29,-.14,.29,.39,.67)
      +peak(-.41,.035,.23,.3,.51)+peak(.08,.41,.26,.33,.42)
      +peak(.025,-.56,.37,.24,.42)+peak(.57,.06,.21,.28,.26);
  let a=4.4*u+18,b=4.6*v+9,amp=.37,ridges=0,weight=1;
  for(let i=0;i<7;i++){
    const ridge=1-abs(noise(a,b));
    ridges += amp*(ridge*ridge-.48)*weight;
    weight=clamp(ridge*1.52);
    const old=a;
    a=1.69*a+1.16*b+37;
    b=-1.16*old+1.69*b+12;
    amp*=.51;
  }
  return .036+Math.max(.015,h*(.86+ridges)+.12*ridges+.04*g);
}
const W=193,H=161,dx=2.24/(W-1),dy=2.1/(H-1);
const height=[];
let peak=0;
for(let j=0;j<H;j++)for(let i=0;i<W;i++){
  const x=i*dx-1.36,y=j*dy-1.02;
  const h=elevation(x,y)+.075*noise(3*x,5*y)+.1;
  peak=Math.max(peak,h);
  height.push(h);
}
const field=[],indices=[];
const z=i=>height[i]/peak;
for(let j=0;j<H;j++){
  for(let i=0;i<W;i++){
    const k=j*W+i;
    const a=(z(i<W-1?k+1:k)-z(i?k-1:k))*.24/dx;
    const b=(z(j<H-1?k+W:k)-z(j?k-W:k))*.24/dy;
    field.push(z(k),clamp(.38+.63*(a*.72+b*.41+.52)/Math.hypot(1,a,b)));
    if(j<H-1){
      const front=(H-1-j)*W+i;
      indices.push(front,front-W);
    }
  }
  if(j<H-1)indices.push(65535);
}
function sample(x,y){
  const u=(x+1.36)/dx,v=(y+1.02)/dy,k=floor(u)+floor(v)*W;
  return mix(mix(z(k),z(k+1),u%1),mix(z(k+W),z(k+W+1),u%1),v%1);
}
// A seamless tile of circular ground returns, in world coordinates.
const dots=Buffer.alloc(256*256);
for(let n=0;n<3200;n++){
  const x=random()*256,y=random()*256,r=.6+random()*.95;
  for(let i=floor(x)-2;i<=x+2;i++)for(let j=floor(y)-2;j<=y+2;j++){
    const k=(i&255)+256*(j&255);
    dots[k]=Math.max(dots[k],255*clamp(r+.45-Math.hypot(i-x,j-y)));
  }
}
const crowns=[],trees=[];
for(let i=0;i<48;i++){
  const t=(i%3+random())/3,az=random()*2*Math.PI;
  const r=t<.21?.005:(1-t)*.33*sqrt(random());
  crowns.push(.5+r*cos(az),.5+r*sin(az),t,random());
}
for(let i=0;i<1850;i++){
  const x=random()*1.36-.75,y=random()*.91-.03,h=sample(x,y);
  if(h>.58||noise(x*8,y*6)<-.3||abs(x-.07-.09*sin(y*12))<.032)continue;
  trees.push((x+.75)/1.36,(y+.03)/.91,h,random());
}
const words=values=>{
  const out=Buffer.alloc(values.length*2);
  values.forEach((v,i)=>out.writeUInt16LE(Math.round(v),2*i));
  return out;
};
const packed=values=>words(values.map(x=>x*65535));
fs.writeFileSync(path.join(__dirname,'../art/mountain.bin'),Buffer.concat([
  packed(field),words(indices),dots,packed(crowns),packed(trees)
]));
