'use strict';

// Deterministic illustrations. Heights are dimensionless, with no survey data.
const terrain = document.createElement('canvas');
terrain.width = 1200;
terrain.height = 820;
const ctx = terrain.getContext('2d');
const root = document.documentElement;
const dark = () => root.dataset.theme === 'dark';
const color = name => getComputedStyle(root).getPropertyValue('--'+name).trim();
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

// Store the field once. The three projections use the same samples and summit.
const N=650, stride=2*N+1;
const field=new Float32Array(stride*stride);
const index=(x,y)=>(y+N)*stride+x+N;
const z=(x,y)=>field[index(x,y)];
let high=0, sx=0, sy=0;
for(let y=-N;y<=N;y++) {
  const span=N-abs(y);
  for(let x=-span;x<=span;x++) {
    let h=elevation(x/N,y/N);
    field[index(x,y)]=h;
    if(h>high){high=h;sx=x;sy=y}
  }
}
for(let i=0;i<field.length;i++)field[i]/=high;

const X = x => 600+560*x/N;
const Y = (y,h) => 431+263*y/N-341*h;
function line(c,x,y,u,v,ink,width=1){
  c.beginPath(); c.moveTo(x,y); c.lineTo(u,v);
  c.strokeStyle=ink; c.lineWidth=width; c.stroke();
}
function dot(c,x,y,r,ink){
  c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=ink;c.fill();
}
function pin(x,y){
  const ink=color('pin');
  line(ctx,x,y,x,y-54,ink,2.5);
  dot(ctx,x,y,5,ink);
  dot(ctx,x,y-54,11,color('paper'));
  dot(ctx,x,y-54,8.5,ink);
}
function markings(){
  const ink=color('muted');
  ctx.save();
  ctx.globalAlpha=.65;
  for(const x of [15,1185]) for(const y of [22,798]){
    line(ctx,x-10,y,x+10,y,ink,1.6);
    line(ctx,x,y-10,x,y+10,ink,1.6);
  }
  ctx.restore();
}
function ramp(stops,k) {
  const f=clamp(k)*(stops.length-1), i=Math.min(floor(f),stops.length-2);
  return stops[i].map((base,j)=>mix(base,stops[i+1][j],f-i));
}
function landShade(x,y) {
  const h=z(x,y);
  if(abs(x)+abs(y)>=N-2)return .34;
  const dx=(z(x+2,y)-z(x-2,y))*N*.155;
  const dy=(z(x,y+2)-z(x,y-2))*N*.155;
  const light=(.75*dx+.37*dy+.58)/sqrt(1+dx*dx+dy*dy);
  return clamp(.29+.5*light+.25*h);
}
function relief(){
  const rng=generator(179);
  const tones=dark()?[[8,29,26],[27,68,56],[79,126,106],[170,198,160],[244,236,197]]:
    [[14,47,42],[36,77,64],[101,135,109],[189,201,161],[253,244,211]];
  const ink=dark()?[6,29,24]:[19,54,44];
  const image=ctx.createImageData(1200,820);
  const pixels=image.data;
  // Front-to-back column traversal. A running horizon hides occluded slopes.
  for(let px=40;px<=1160;px++){
    const x=Math.round((px-600)*N/560), span=N-abs(x);
    const edge=z(x,span), foot=Y(span,0)+62;
    let top=Math.round(Y(span,edge));
    const right=x>0;
    for(let py=top;py<=foot;py++){
      const depth=foot-py;
      const band=depth+7*sin(.015*px)+3*noise(px*.017,4)+1.4*noise(px*.043,9);
      const light=(right?.2:.54)+.055*sin(band*.34)+.04*sin(band*1.7)
        +.08*(rng()-.5)+.055*noise(px*.031,depth*.16);
      const rgb=ramp(tones,depth<2?.05:light);
      const p=(py*1200+px)*4;
      pixels[p]=rgb[0];pixels[p+1]=rgb[1];pixels[p+2]=rgb[2];pixels[p+3]=255;
    }
    for(let y=span-1;y>=-span;y--){
      const h=z(x,y), screenY=Y(y,h), row=Math.round(screenY);
      if(row>=top)continue;
      const k=landShade(x,y), last=z(x,y+1);
      for(let py=row;py<top;py++){
        const height=mix(h,last,clamp((py-screenY)/(Y(y+1,last)-screenY)));
        const level=height*36, contour=Math.round(level);
        const width=contour%5===0?.089:.044;
        const stroke=.84*clamp(1.35-abs(level-contour)/width);
        const hatch=(px+py*2)%7<2?.085:0;
        const rgb=ramp(tones,k+(rng()-.5)*.12-hatch);
        const p=(py*1200+px)*4;
        for(let j=0;j<3;j++)pixels[p+j]=mix(rgb[j],ink[j],stroke);
        pixels[p+3]=255;
      }
      top=row;
    }
  }
  ctx.putImageData(image,0,0);
  pin(X(sx),Y(sy,1));
}
function contours(){
  const img=ctx.createImageData(1200,820), data=img.data;
  const stops=dark()?[[20,45,39],[45,80,66],[77,106,86]]:[[236,235,211],[194,210,181],[149,177,144]];
  const ink=dark()?[207,225,180]:[24,69,55];
  for(let py=0;py<820;py++)for(let px=0;px<1200;px++){
    const x=Math.round((px-600)*N/570),y=Math.round((py-410)*N/389);
    if(abs(x)+abs(y)>N)continue;
    const h=z(x,y),level=h*36, n=Math.round(level);
    const slope=Math.hypot(z(x+1,y)-z(x-1,y),z(x,y+1)-z(x,y-1));
    const w=Math.max(.018,slope*22)*(n%5===0?2.1:1);
    const strength=clamp(1.42-abs(n-level)/w)*(n%5===0?.97:.75);
    const rgb=ramp(stops,h*.76+landShade(x,y)*.24),p=(py*1200+px)*4;
    for(let j=0;j<3;j++)data[p+j]=mix(rgb[j],ink[j],strength);
    data[p+3]=255;
  }
  ctx.putImageData(img,0,0);
  pin(X(sx)+10*sx/N,410+389*sy/N);
}
function points(){
  const rng=generator(378);
  const stops=dark()?['#6c9e85','#a4c9a9','#d9d69a','#fac66b','#ff855a']:
    ['#184335','#427d69','#8d9c52','#ce8a33','#df472a'];
  ctx.globalAlpha=.82;
  for(let y=-N;y<=N;y+=4){
    const end=N-abs(y);
    for(let x=-end;x<=end;x+=4){
      const h=z(x,y);
      ctx.fillStyle=stops[Math.min(4,floor(h*5.8))];
      ctx.fillRect(X(x)+rng()*3-2,Y(y,h)+rng()*3-2,2.6,2.6);
    }
  }
  ctx.globalAlpha=1;
  pin(X(sx),Y(sy,1));
}
// Paper illustrations depict mapping concepts, not results from the papers.
function renderView(view,theme){
  root.dataset.theme=theme;
  ctx.clearRect(0,0,1200,820);
  ({relief,contours,points})[view]();
  markings();
  return terrain.toDataURL('image/webp',.94);
}
function makeThumbnail(){
  const canvas=document.createElement('canvas');
  canvas.width=360;
  canvas.height=252;
  return canvas.getContext('2d');
}
function thumbnails(){
  const a=makeThumbnail();
  const b=makeThumbnail();
  const tones=[[20,68,60],[84,129,101],[182,190,126],[248,215,146],[220,117,65],[147,63,39]];
  const rng=generator(7);
  for(let j=0;j<252;j++)for(let i=0;i<360;i++){
    const x=i-180,y=j-190;
    const h=z(x,y), n=h*19;
    const rgb=ramp(tones,h*1.19-.16+.17*(landShade(x,y)-.5)+.045*(rng()-.5));
    a.fillStyle='rgb('+rgb.join(',')+')';a.fillRect(i,j,1,1);
    if(abs(n-Math.round(n))<.046){a.fillStyle='#fff7dfbc';a.fillRect(i,j,1,1)}
  }
  const palette=['#dfad61','#f2daa1','#caca88','#94b083','#659579','#2b6355','#18473d'];
  for(let y=0;y<252;y+=3)for(let x=0;x<360;x+=3){
    const u=x*.91+y*.41,v=y*.91-x*.41;
    const t=noise(x*.012,y*.013)+.37*noise(x*.034,y*.034)+.15*rng();
    const crop=cell(floor(u/21),floor(v/12));
    const k=t>.26?5+(t>.71?1:0):floor(clamp(.42+.38*crop+t*.24)*5);
    const river=179+64*sin(y*.028)-.4*(y-100)+15*sin(y*.062)+noise(x*.043,y*.04)*4;
    const d=abs(x-river);
    b.fillStyle=d<12?'#2f6b7b':d<17?'#b7d4be':palette[k];
    b.fillRect(x,y,3,3);
  }
  return [a,b].map(c=>c.canvas.toDataURL('image/webp',.96));
}
