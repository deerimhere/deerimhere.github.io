'use strict';
function makeMountain(canvas) {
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


  // The mesh and every return share this synthetic height field.
  const gl=canvas.getContext('webgl2',{antialias:false,powerPreference:'low-power'});
  if(!gl)throw Error('WebGL2 unavailable');
  const small=matchMedia('(max-width:900px)').matches;
  const W=small?301:461,H=small?251:371,total=W*H;
  const trees=small?1900:4100, samples=small?54:96;
  const vertices=new Float32Array(6*(total+trees*samples/2));
  const step=2.6/(W-1),dy=2.1/(H-1);
  let peak=0;
  for(let j=0;j<H;j++)for(let i=0;i<W;i++){
    const x=i*step-1.48,y=j*dy-1.02;
    const k=j*W+i;
    const h=elevation(x,y)+.075*noise(3*x,5*y)+.10;
    vertices[k*6]=x;
    vertices[k*6+1]=y;
    vertices[k*6+2]=h;
    vertices[k*6+4]=random();
    peak=Math.max(peak,h);
  }
  const height=i=>vertices[6*i+2];
  for(let k=0;k<total;k++)vertices[k*6+2]/=peak;
  for(let i=0;i<total;i++){
    const a=(height(Math.min(total-1,i+1))-height(Math.max(0,i-1)))*.24/step;
    const b=(height(Math.min(total-1,i+W))-height(Math.max(0,i-W)))*.24/dy;
    vertices[6*i+3]=clamp(.38+.63*(a*.72+b*.41+.52)/Math.hypot(1,a,b));
  }
  function sample(x,y){
    const u=(x+1.48)/step,v=(y+1.02)/dy;
    const i=floor(u)+floor(v)*W;
    return mix(mix(height(i),height(i+1),u%1),mix(height(i+W),height(i+W+1),u%1),v%1);
  }
  let count=total;
  // Irregular stands of conifers with separate crown and trunk returns.
  for(let i=0;i<trees;i++){
    const x=random()*1.36-.75,y=random()*.91-.03,h=sample(x,y);
    if(h>.58||noise(x*8,y*6)<-.30||abs(x-.07-.09*sin(y*12))<.032)continue;
    const size=.031+random()*.072,light=.55+random()*.45;
    for(let j=0;j<samples;j++){
      const t=random(),az=random()*6.283,r=t<.23?.0004:(1.-t)*size*.33*sqrt(random());
      // Keep every other return without changing the random sequence of stands.
      const seed=random();
      if(j%2)continue;
      const k=count++*6;
      vertices[k]=x+r*cos(az);vertices[k+1]=y+r*sin(az);
      vertices[k+2]=h+size*t;vertices[k+3]=light;
      vertices[k+4]=seed;vertices[k+5]=t+.01;
    }
  }
  const grove={x:.192,y:.448,z:sample(.192,.448)+.017};
  const vertex=`#version 300 es
  precision highp float;
  layout(location=0) in vec3 pos;
  layout(location=1) in vec3 attr;
  uniform vec4 focus, lens, tilt, mode;
  uniform float magnification,canopyWeight;
  uniform highp int layer;
  out vec4 shape;
  out float density;
  out vec3 world;
  void main(){
    density=gl_InstanceID==3?smoothstep(1.6,2.6,magnification):1.;
    float seed=attr.y;
    vec3 p=pos;
    if(layer==1){
      vec2 jitter=fract(vec2(73.71,19.33)*(seed+float(gl_InstanceID)*.513))-.5;
      if(attr.z==0.) p.xy+=jitter*lens.w;
      if(attr.z==0.) p.z+=(1.-mode.w)*(.01+seed*.108);
    }
    // Positive distances are still forest. Sample after jitter so all returns
    // and the surface meet the same scanning plane, even as the camera turns.
    float beam=mode.z-p.x-.32*p.y;
    if(layer==1){
      float reveal=smoothstep(-.014,.002,beam);
      density*=max(reveal,attr.z>0.?canopyWeight:mode.x);
      if(density<=0.){
        gl_Position=vec4(2.,2.,2.,1.);
        gl_PointSize=1.;
        return;
      }
    }
    vec2 delta=p.xy-focus.xy;
    vec2 rot=mat2(tilt.x,tilt.y,-tilt.y,tilt.x)*delta;
    float x=lens.x+rot.x*lens.y;
    float y=focus.w+rot.y*tilt.z-(p.z-focus.z)*tilt.w;
    gl_Position=vec4(2.*x-1.,1.-2.*y,-rot.y*.39-p.z*.41-(layer==1?.014:0.),1.);
    gl_PointSize=lens.z*mix(.86,1.67,seed)*(attr.z>0.?1.35:1.);
    shape=vec4(attr,beam);
    world=p;
  }`;
  const fragment=`#version 300 es
  precision highp float;
  uniform vec4 mode;
  uniform highp int layer;
  uniform bool night;
  in vec4 shape;
  in float density;
  in vec3 world;
  out vec4 color;
  float line(float x,float k){
    return 1.-smoothstep(.0,max(.00001,k*fwidth(x)),abs(fract(x+.5)-.5));
  }
  void main(){
    float r=0.;
    if(layer==1){
      r=length(gl_PointCoord-.5);
      if(r>.5)discard;
    }
    float sun=shape.x, tree=shape.z, d=abs(shape.w), h=world.z;
    float map=mode.y;
    vec3 laser=night?vec3(1.,.32,.12):vec3(.96,.15,.04);
    vec3 bg=night?vec3(.072,.083,.11):vec3(1.);
    vec3 high=night?vec3(1.,.43,.15):vec3(.85,.20,.05);
    vec3 low=night?vec3(.035,.47,.83):vec3(.09,.15,.30);
    vec3 jade=night?vec3(.22,.94,.8):vec3(.105,.39,.62);
    vec3 gold=night?vec3(1.,.91,.5):vec3(.94,.54,.17);
    float edge=smoothstep(-1.01,-.45,world.y)*(1.-smoothstep(.81,1.06,world.y));
    float topo=0.;
    vec3 chart=vec3(0.);
    if(layer==0){
      topo=max(line(h*58.,.84)*.54,line(h*11.6,1.2));
      if(map>0.){
        float grid=max(line(world.x*20.,.74),line(world.y*20.,.74));
        chart=mix(bg,jade,clamp(.08*h+topo+.13*grid,0.,1.));
        if(map==1.){
          color=vec4(chart,edge);
          return;
        }
      }
    }
    vec3 ramp=mix(low,jade,smoothstep(.10,.37,h));
    ramp=mix(ramp,gold,smoothstep(.36,.64,h));
    ramp=mix(ramp,high,smoothstep(.6,.87,h));
    float pulse=mode.z< -1.84?0.:exp(-d*47.);
    if(layer==1){
      float a=density*(.60+.40*shape.y)*(1.-smoothstep(.29,.51,r));
      if(tree>0.){
        ramp=night?mix(jade,gold,tree*.89):mix(low,vec3(.08,.54,.64),tree);
        a*=.98;
      }
      vec3 c=mix(bg,ramp,.44+.68*sun);
      c=mix(c,laser,min(1.,1.5*pulse));
      color=vec4(c,a*edge);
      return;
    }
    vec3 terrain=mix(night?vec3(.035,.12,.15):vec3(.20,.30,.44),night?vec3(.76,.87,.69):vec3(.97,.96,.91),sun);
    terrain=mix(terrain,night?vec3(.04,.2,.2):vec3(.105,.23,.35),topo*.54);
    if(mode.z< -1.84 && mode.x==0.){
      color=vec4(mix(terrain,chart,map),edge);
      return;
    }
    vec3 tint=mix(bg,ramp,.048+.39*sun+.20*topo);
    float cloud=max(mode.x,smoothstep(-.014,.002,shape.w));
    vec3 c=mix(mix(terrain,chart,map),tint,cloud);
    float core=1.-smoothstep(.0005,.0014+fwidth(shape.w),d);
    c=mix(c,laser,min(1.,.39*pulse+.72*core));
    color=vec4(c,edge);
  }`;
  const program=gl.createProgram();
  for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
    const shader=gl.createShader(type);
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    gl.attachShader(program,shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))
    throw Error(gl.getAttachedShaders(program).map(s=>gl.getShaderInfoLog(s)).join(' ')+gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  // Pack columns within each horizontal band. Visible columns in a band
  // share one draw range per layer, including when looking down at the map.
  const cols=20,rows=5,tiles=cols*rows;
  const dx=2.6/cols,band=2.1/rows;
  const sorted=new Float32Array(count*6),remap=new Uint32Array(total);
  function pack(start,end){
    const offsets=new Uint32Array(tiles+1),keys=new Uint8Array(end-start);
    for(let i=start;i<end;i++){
      const col=Math.max(0,Math.min(cols-1,floor((vertices[6*i]+1.48)/dx)));
      const row=Math.max(0,Math.min(rows-1,floor((vertices[6*i+1]+1.02)/band)));
      const key=row*cols+col;
      keys[i-start]=key;
      offsets[key+1]++;
    }
    offsets[0]=start;
    for(let i=1;i<=tiles;i++)offsets[i]+=offsets[i-1];
    const next=offsets.slice();
    for(let i=start;i<end;i++){
      const dest=next[keys[i-start]]++;
      if(i<total)remap[i]=dest;
      for(let j=0;j<6;j++)sorted[dest*6+j]=vertices[i*6+j];
    }
    return offsets;
  }
  const ground=pack(0,total),canopy=pack(total,count);
  // Both grid sizes divide evenly. Run strips along the longer tile axis.
  const across=(W-1)/cols,down=(H-1)/rows;
  const stride=(2*down+3)*across;
  const elements=new Uint32Array(tiles*stride);
  let index=0;
  for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
    for(let i=0;i<across;i++){
      const base=row*down*W+col*across+i;
      for(let j=0;j<=down;j++){
        elements[index++]=remap[base+j*W];
        elements[index++]=remap[base+j*W+1];
      }
      elements[index++]=0xffffffff;
    }
  }
  gl.bufferData(gl.ARRAY_BUFFER,sorted,gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,elements,gl.STATIC_DRAW);
  gl.vertexAttribPointer(0,3,gl.FLOAT,false,24,0);
  gl.vertexAttribPointer(1,3,gl.FLOAT,false,24,12);
  gl.enableVertexAttribArray(0);
  gl.enableVertexAttribArray(1);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  const loc=name=>gl.getUniformLocation(program,name);
  const magnification=loc('magnification'),canopyWeight=loc('canopyWeight');
  const focus=loc('focus'),lens=loc('lens'),tilt=loc('tilt'),mode=loc('mode'),layer=loc('layer'),night=loc('night');
  gl.enable(gl.DEPTH_TEST);
  const ranges=[];
  // Poll without waiting. While the GPU is busy, keep only the latest pose.
  let pending;
  function ready(){
    if(!pending)return true;
    if(gl.clientWaitSync(pending,0,0)===gl.TIMEOUT_EXPIRED)return false;
    gl.deleteSync(pending);
    pending=null;
    return true;
  }
  function draw(angle,map,cloud,scan,growth,dark,zoom,p,q,mobile,ht,crowns,bioEnd,lift){
    const cx=mix(-.05,grove.x,q),cy=mix(-.05,grove.y,q);
    const cz=mix(.215+.39*p,grove.z,q);
    const mid=mobile?.5:.697;
    const vertical=(mobile?.715:.54)+(mobile?.079:.106)*(1-p)-lift;
    const sx=(mobile?.87:.62)*zoom;
    const sy=(mobile?mix(ht<760?.095:.17,.17,p):.314)*zoom*(1+map*.82-q*.55*(1-map));
    const smallHeight=Math.max(.10,Math.min(.285,(.76-(bioEnd+27)/ht)/.79));
    const sz=(mobile?mix(smallHeight,.285,p):.475)*zoom*(1-map)*(1+.21*q);
    const c=cos(angle),s=sin(angle);
    gl.viewport(0,0,canvas.width,canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.uniform1f(magnification,zoom);
    gl.uniform1f(canopyWeight,crowns);
    gl.uniform4f(focus,cx,cy,cz,vertical);
    const diameter=Math.max(1.25,canvas.width/(mobile?430:1050))*Math.pow(zoom,.42);
    // Compensate for fewer ground returns in the opening view.
    gl.uniform4f(lens,mid,sx,Math.min(4.2,diameter*(1+.18*(1-clamp(p/.2)))),step*1.36);
    gl.uniform4f(tilt,c,s,sy,sz);
    gl.uniform4f(mode,cloud,map,scan,growth);
    gl.uniform1i(night,dark);
    gl.uniform1i(layer,0);
    // Invert the horizontal projection at both ends of each band.
    // Allow for jitter, point radius and the full range of heights.
    const pad=.015+6/(canvas.width*sx),margin=.01*sy+6/canvas.height;
    const slope=s/c;
    const left=cx-mid/(sx*c)-pad,right=cx+(1-mid)/(sx*c)+pad;
    // The second paper restores the surface first, then the trees.
    const returning=cloud>.001;
    ranges.length=0;
    for(let row=0;row<rows;row++){
      const y=row*band-1.02;
      const a=(y-cy)*slope,b=(y+band-cy)*slope;
      const x0=left+Math.min(a,b),x1=right+Math.max(a,b);
      const lo=(x0-cx)*s,hi=(x1-cx)*s;
      const top=vertical+sy*(Math.min(lo,hi)+(y-cy)*c)-(1.12-cz)*sz;
      const bottom=vertical+sy*(Math.max(lo,hi)+(y+band-cy)*c)+cz*sz;
      if(top>1+margin||bottom<-margin)continue;
      const start=Math.max(0,floor((x0+1.48)/dx));
      const end=Math.min(cols,Math.ceil((x1+1.48)/dx));
      if(end<=start)continue;
      const base=row*cols;
      gl.drawElements(gl.TRIANGLE_STRIP,(end-start)*stride,gl.UNSIGNED_INT,(base+start)*stride*4);
      const cut=returning?end:Math.min(end,Math.ceil((scan+.025-.32*y+1.48)/dx));
      if(cut>start)ranges.push(base+start,base+cut);
    }
    if(ranges.length)drawPoints(returning?4:2,!returning||crowns>.001);
    pending=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
  }
  function drawPoints(copies,showTrees){
    gl.uniform1i(layer,1);
    gl.depthMask(false);
    for(let i=0;i<ranges.length;i+=2){
      const start=ground[ranges[i]],end=ground[ranges[i+1]];
      gl.drawArraysInstanced(gl.POINTS,start,end-start,copies);
    }
    if(showTrees)for(let i=0;i<ranges.length;i+=2){
      const start=canopy[ranges[i]],end=canopy[ranges[i+1]];
      if(end>start)gl.drawArrays(gl.POINTS,start,end-start);
    }
    gl.depthMask(true);
  }
  return {ready,draw};
}
