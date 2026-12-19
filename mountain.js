'use strict';

// The surface and instanced trees share one camera and scanning plane.
const projection=`
  uniform vec4 lens,focus,pose;
  uniform float scan;
  out vec3 world;
  out float beam;
  void project(vec3 p){
    world=p;
    beam=scan-p.x-.32*p.y;
    vec2 q=p.xy-focus.xy;
    vec2 r=mat2(pose.x,pose.y,-pose.y,pose.x)*q;
    vec2 xy=lens.xy+r*lens.zw-vec2(0.,(p.z-focus.z)*focus.w);
    gl_Position=vec4(2.*xy.x-1.,1.-2.*xy.y,-r.y*.39-p.z*.41,1.);
  }`;
const surface=`#version 300 es
  layout(location=0) in vec2 field;
  out float sun;
  out vec2 stipple;
  ${projection}
  void main(){
    vec2 uv=vec2(gl_VertexID%193,gl_VertexID/193)/vec2(192.,160.);
    vec3 p=vec3(uv*vec2(2.24,2.1)-vec2(1.36,1.02),field.x);
    project(p);
    // Anchor dots to each hillside in its end-on projection.
    stipple=pose.w>6.
      ?pose.w*vec2(.97*p.x-.25*p.y,.04*p.x+.16*p.y-.66*p.z)
      :pose.w*vec2(p.x,.36*p.y-.55*p.z);
    sun=field.y;
  }`;
const trees=`#version 300 es
  layout(location=0) in vec4 samplePoint;
  layout(location=1) in vec4 tree;
  uniform float crowns;
  out vec3 tint;
  ${projection}
  void main(){
    vec3 base=tree.xyz*vec3(1.36,.91,1.)-vec3(.75,.03,0.);
    vec2 offset=samplePoint.xy-.5;
    vec2 rot=vec2(cos(tree.w*31.),sin(tree.w*31.));
    offset=mat2(rot.x,rot.y,-rot.y,rot.x)*offset;
    float size=.032+.075*tree.w;
    project(base+size*vec3(offset,samplePoint.z));
    gl_Position.z-=.014;
    if(beam<-.01&&crowns==0.)gl_Position.x=2.;
    gl_PointSize=pose.z*(.9+.85*samplePoint.w);
    tint=vec3(samplePoint.z,.67+.33*samplePoint.w,max(crowns,smoothstep(-.01,.0,beam)));
  }`;
const palette=`
  precision highp float;
  uniform vec3 paper,jade,low,gold,laser;
  in vec3 world;
  in float beam;
  out vec4 color;
  float pulse(){
    return 1.-smoothstep(0.,.047,abs(beam));
  }`;
const canopy=`#version 300 es
  ${palette}
  in vec3 tint;
  void main(){
    vec2 v=gl_PointCoord-.5;
    float a=(1.-smoothstep(.08,.25,dot(v,v)))*tint.y*tint.z;
    if(a<=0.)discard;
    vec3 c=paper.r>.5?mix(low,vec3(.08,.54,.64),tint.x):mix(jade,gold,.9*tint.x);
    color=vec4(mix(c,laser,pulse()),a);
  }`;
const relief=`#version 300 es
  ${palette}
  uniform sampler2D dots;
  uniform vec3 shadow,snow,highColor;
  uniform float chart,cloud;
  in float sun;
  in vec2 stipple;
  float line(float x,float width){
    return 1.-smoothstep(.0,max(.00001,width*fwidth(x)),abs(fract(x+.5)-.5));
  }
  void main(){
    float h=world.z;
    float topo=max(.48*line(h*58.,.82),line(h*11.6,1.16));
    vec3 ink=mix(shadow,jade,.16);
    vec3 c=mix(mix(shadow,snow,sun),ink,.6*topo);
    if(chart>0.){
      float grid=max(line(world.x*20.,.74),line(world.y*20.,.74));
      c=mix(c,mix(paper,jade,min(1.,.08*h+topo+.17*grid)),chart);
    }
    float core=1.-smoothstep(.0005,.0014+fwidth(beam),abs(beam));
    if(cloud>0.||beam>-.055){
      vec3 ramp=mix(low,jade,smoothstep(.10,.37,h));
      ramp=mix(ramp,gold,smoothstep(.36,.64,h));
      ramp=mix(ramp,highColor,smoothstep(.6,.87,h));
      float grain=textureLod(dots,stipple,0.).r;
      grain=mix(.66*grain,.42*smoothstep(.48,1.,grain),cloud);
      vec3 points=mix(paper,ramp,min(1.,.04+.29*sun+.16*topo+grain));
      c=mix(c,points,max(cloud,smoothstep(-.006,.002,beam)));
      c=mix(c,laser,min(1.,.34*pulse()+.74*core));
    }
    float edge=smoothstep(-1.01,-.45,world.y)*(1.-smoothstep(.81,1.06,world.y));
    color=vec4(mix(paper,c,edge),1.);
  }`;

function makeMountain(canvas,data){
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,powerPreference:'low-power'});
  if(!gl)throw Error('WebGL2 unavailable');
  function program(vertex,fragment){
    const p=gl.createProgram();
    for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
      const shader=gl.createShader(type);
      gl.shaderSource(shader,source);
      gl.compileShader(shader);
      gl.attachShader(p,shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(p);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p)+
      gl.getAttachedShaders(p).map(s=>gl.getShaderInfoLog(s)).join(' '));
    const loc={};
    for(const name of ['lens','focus','pose','scan','chart','cloud','crowns','paper','jade','low','gold','laser','shadow','snow','highColor']){
      loc[name]=gl.getUniformLocation(p,name);
    }
    return {p,loc};
  }
  const land=program(surface,relief),forest=program(trees,canopy);
  let offset=0;
  function take(bytes){
    const slice=new Uint8Array(data,offset,bytes);
    offset+=bytes;
    return slice;
  }
  function buffer(target,bytes){
    gl.bindBuffer(target,gl.createBuffer());
    gl.bufferData(target,take(bytes),gl.STATIC_DRAW);
  }
  function attribute(index,width,count){
    buffer(gl.ARRAY_BUFFER,width*count*2);
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index,width,gl.UNSIGNED_SHORT,true,0,0);
  }
  const mesh=gl.createVertexArray(),stand=gl.createVertexArray();
  gl.bindVertexArray(mesh);
  attribute(0,2,193*161);
  const indices=(193*2+1)*160;
  buffer(gl.ELEMENT_ARRAY_BUFFER,indices*2);
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,256,256,0,gl.RED,gl.UNSIGNED_BYTE,take(256*256));
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.bindVertexArray(stand);
  attribute(0,4,48);
  const count=(data.byteLength-offset)/8;
  if(!Number.isInteger(count)||count<1)throw Error('Invalid terrain');
  attribute(1,4,count);
  // Each instance adds one crown sample to all trees.
  gl.vertexAttribDivisor(0,1);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  gl.frontFace(gl.CW);
  gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);

  function theme(dark){
    const colors=dark?{
      paper:[.071,.082,.11],jade:[.22,.94,.8],low:[.035,.47,.83],gold:[1,.91,.5],
      laser:[1,.32,.12],shadow:[.035,.12,.15],snow:[.76,.87,.69],highColor:[1,.43,.15]
    }:{
      paper:[1,1,1],jade:[.105,.39,.62],low:[.09,.15,.30],gold:[.94,.54,.17],
      laser:[.96,.15,.04],shadow:[.20,.30,.44],snow:[.97,.96,.91],highColor:[.85,.20,.05]
    };
    gl.clearColor(...colors.paper,1);
    for(const {p,loc} of [land,forest]){
      gl.useProgram(p);
      for(const key in colors)gl.uniform3fv(loc[key],colors[key]);
    }
  }
  const mix=(a,b,t)=>a+(b-a)*t;
  function draw({angle,map,cloud,scan,zoom,p,q,mobile,ht,crowns,bioEnd,lift}){
    const crop=mobile?0:.18;
    const mid=mobile?.5:.697;
    const vertical=(mobile?.715:.54)+(mobile?.079:.106)*(1-p)-lift;
    const sx=(mobile?.87:.62)*zoom;
    const sy=(mobile?mix(ht<760?.095:.17,.17,p):.314)*zoom*(1+map*.82-q*.55*(1-map));
    const smallHeight=Math.max(.10,Math.min(.285,(.76-(bioEnd+27)/ht)/.79));
    const sz=(mobile?mix(smallHeight,.285,p):.475)*zoom*(1-map)*(1+.21*q);
    const frequency=mobile?(q>0?7:2.5):(q>0?12:4.4);
    const diameter=Math.min(3.1,Math.max(1.4,canvas.width/(mobile?365:710))*Math.pow(zoom,.43));
    function camera({p:program,loc}){
      gl.useProgram(program);
      gl.uniform4f(loc.lens,(mid-crop)/(1-crop),vertical,sx/(1-crop),sy);
      gl.uniform4f(loc.focus,mix(-.05,.192,q),mix(-.05,.448,q),mix(.215+.39*p,.314,q),sz);
      gl.uniform4f(loc.pose,Math.cos(angle),Math.sin(angle),diameter,frequency);
      gl.uniform1f(loc.scan,scan);
    }
    gl.viewport(0,0,canvas.width,canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    camera(land);
    gl.uniform1f(land.loc.chart,map);
    gl.uniform1f(land.loc.cloud,cloud);
    gl.bindVertexArray(mesh);
    gl.drawElements(gl.TRIANGLE_STRIP,indices,gl.UNSIGNED_SHORT,0);
    if(scan<-.81&&!crowns)return;
    camera(forest);
    gl.uniform1f(forest.loc.crowns,crowns);
    gl.bindVertexArray(stand);
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    gl.drawArraysInstanced(gl.POINTS,0,count,crowns?48:30);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }
  // Leave room for one frame in flight while the next is submitted.
  let older,newer;
  function busy(){
    if(!older)return false;
    if(gl.clientWaitSync(older,0,0)===gl.TIMEOUT_EXPIRED)return true;
    gl.deleteSync(older);
    return false;
  }
  function submit(scene){
    draw(scene);
    older=newer;
    newer=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
  }
  return {draw:submit,theme,busy};
}

// Keep WebGL setup, uploads and frame submission off the document thread.
let renderer,view,night,retry;
async function start(canvas){
  const response=await fetch('art/mountain.bin');
  if(!response.ok)throw Error(response.status);
  const data=await response.arrayBuffer();
  function initialize(){
    renderer=makeMountain(canvas,data);
    night=undefined;
    postMessage('ready');
  }
  canvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault();
    clearTimeout(retry);
    renderer=null;
    postMessage('lost');
  });
  canvas.addEventListener('webglcontextrestored',initialize);
  initialize();
}
onmessage=({data})=>{
  if(data.canvas){
    view=data.canvas;
    start(view).catch(()=>postMessage('failed'));
    return;
  }
  if(!renderer)return;
  if(renderer.busy()){
    retry=setTimeout(()=>postMessage('retry'),8);
    return;
  }
  if(view.width!==data.w)view.width=data.w;
  if(view.height!==data.h)view.height=data.h;
  if(night!==data.dark){
    night=data.dark;
    renderer.theme(night);
  }
  renderer.draw(data);
  postMessage('drawn');
};
