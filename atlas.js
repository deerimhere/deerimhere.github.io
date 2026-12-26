'use strict';
// Data coordinates run west to east, north to south. The viewing meridian
// is independent of the cuts, so a visitor can turn the atlas with one finger.
async function readGlobe() {
  const packed=Uint8Array.from(atob(globeData),c=>c.charCodeAt(0));
  const raw=new Uint8Array(await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const n=1440*720;
  if(raw.length!==2*n)throw Error('Incomplete global grid');
  const data=new Uint8Array(n*2);
  for(let i=0;i<n;i++){data[i*2]=raw[i];data[i*2+1]=raw[i+n]}
  return data;
}
function makeAtlas(canvas,grid) {
  const gl=canvas.getContext('webgl2',{powerPreference:'low-power',alpha:true,antialias:true,premultipliedAlpha:true});
  if(!gl) return null;
  const shared=`#version 300 es
  precision highp float;
  precision highp int;
  uniform float foot;
  uniform float us;
  uniform vec4 camera; // pixel centre, horizon framing, horizon height
  uniform vec4 view; // bend, meridian, scale, tilt
  uniform vec4 scene; // night, classification, apart, time
  uniform vec4 pointer; // xy in CSS, strength, active tile
  uniform vec4 screen; // dimensions in css pixels, pixel ratio, location marker
  uniform vec4 control; // scan, palette, pulse, focus
  uniform highp sampler2D earth;
  uniform int pass;
  const float PI=3.14159265;
  float rnd(vec2 p){
    vec3 h=fract(p.xyx*vec3(.1031,.1030,.0973));
    h+=dot(h,h.yzx+33.33);
    return fract((h.x+h.y)*h.z);
  }
  float heightAt(vec2 p){return textureLod(earth,p,0.).r*255.-128.;}
  float typeAt(vec2 p){
    return floor(texelFetch(earth,ivec2(fract(p.x)*1440.,clamp(p.y,0.,.99999)*720.),0).g*255.+.5);
  }
  `;
  const vs=shared+`
  layout(location=0) in vec3 tile;
  out vec2 uv;
  out vec3 normal;
  out vec4 detail;
  out vec2 local;
  flat out float part;
  out float glow;
  void main(){
    float t=scene.w;
    float bend=view.x;
    float roll=max(.0001,bend);
    float size=view.z;
    vec2 st=tile.xy;
    float seed=0.;
    if(pass==1){
      // Stratified cloud of satellite samples, denser near the equator.
      int nx=screen.x<490.?580:890;
      vec2 cell=vec2(gl_VertexID%nx,gl_VertexID/nx);
      seed=rnd(cell+2.);
      st=(cell+vec2(seed,rnd(cell+13.)))/vec2(nx,nx/2);
    }
    vec2 a=(st-.5)*vec2(2.*PI,PI);
    float lon=a.x*roll,lat=a.y*roll;
    uv=st+vec2(view.y,0.);
    float el=heightAt(uv);
    float land=typeAt(uv);
    float ridges=max(0.,el);
    float relief=ridges*ridges*.000006+.00024*ridges;
    float dotH=0.;
    if(pass==1)dotH=mix(.002,.020,seed*seed)*(land<6.?1.:.3);
    float r=1.+(relief+dotH)*(1.-scene.y);
    vec3 sphere=vec3(sin(lon)*cos(lat),sin(lat),cos(lon)*cos(lat));
    float tilt=view.w*bend*bend;
    mat2 rot=mat2(cos(tilt),-sin(tilt),sin(tilt),cos(tilt));
    vec3 pos=sphere;
    pos.xy/=roll;
    pos.z=(pos.z-1.)/roll+bend;
    pos+=sphere*(r-1.)*(1.-us);
    pos.yz=rot*pos.yz;
    normal=sphere;
    normal.yz=rot*normal.yz;
    vec2 cell=floor(min(st,.99999)*vec2(48.,24.));
    vec2 block=floor(cell/4.);
    // Stepped seams give adjoining satellite swaths interlocking teeth.
    if(mod(cell.y,4.)==1.&&mod(cell.x,4.)==0.&&block.x>0.)block.x-=1.;
    if(mod(cell.y,4.)==3.&&mod(cell.x,4.)==3.&&block.x<11.)block.x+=1.;
    part=pass==1?block.y*12.+block.x:tile.z;
    float id=part+1.;
    float f=rnd(vec2(id,5.));
    float g=rnd(vec2(id,17.));
    // Spread from the centre out, then lock along the same wave in reverse.
    float lag=.45*(.6*f+.4*abs(mod(part,12.)-5.5)/5.5);
    float apart=pass==4?0.:smoothstep(lag,.55+lag,scene.z);
    float lift=apart*(.022+.12*f*f);
    float activePiece=1.-step(.1,abs(pointer.w-part));
    float hover=pointer.z*activePiece;
    float freePiece=step(.70,g);
    float jump=lift*freePiece;
    float midY=(floor(part/12.)-2.5);
    float midX=mod(part,12.)-5.5;
    vec2 slide=vec2(.011*midX,.014*midY)*apart;
    slide.x+=jump*sign(f-.38)*1.65;
    slide.y+=(g-.5)*.13*apart;
    slide*=(1.-hover*.93)*.54;
    // Curve the meridians as the globe opens, leaving latitude linear.
    float north=2.*st.y-1.;
    pos.x*=mix(1.,1.14*(1.-.39*north*north),1.-bend);
    pos.xy+=slide;
    pos.z+=lift*.18;
    if(pass==2){
      // A moving point and a short tail on an inclined orbital path.
      float k=gl_VertexID==720?fract(t*.036+.42):float(gl_VertexID)/719.;
      float theta=6.283185*k;
      float angle=-.425;
      vec3 ring=vec3(cos(theta)*1.33,sin(theta)*.325,sin(theta)*1.33);
      ring.xy=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*ring.xy;
      pos=ring;
      float phase=fract(t*.036+.42-k);
      glow=gl_VertexID==720?-1.:phase;
      gl_PointSize=screen.z*(gl_VertexID==720?20.:1.15+2.4*exp(-phase*30.));
      normal=vec3(0.,0.,1.);
    }else{
      float k=rnd(st*127.);
      glow=seed;
      gl_PointSize=screen.z*(.9+1.25*k+3.5*pow(k,30.))*(screen.x<490.?.73:1.);
    }
    vec2 pixel=pos.xy*size+camera.xy;
    // At the horizon the satellite traces the edge of the title.
    if(pass==2){
      float path=fract(t*.057+.69);
      float u=gl_VertexID==720?path:float(gl_VertexID)/719.;
      float phase=fract(path-u);
      vec2 arc=vec2(u*screen.x,camera.w+screen.y*(.105-.19*u+.43*(u-.5)*(u-.5)));
      pixel=mix(pixel,arc,camera.z);
      pos.z=mix(pos.z,1.65,camera.z);
      if(camera.z>.5){
        glow=gl_VertexID==720?-1.:phase;
        gl_PointSize=screen.z*(gl_VertexID==720?24.:1.45+2.6*exp(-phase*43.));
      }
    }
    // Fill only the seams with the unshifted relief layer behind the tiles.
    if(pass==4)pos.z=-2.6+.1*pos.z;
    local=pixel;
    detail=vec4(el,land,f,g);
    gl_Position=vec4((pixel/screen.xy*2.-1.)*vec2(1.,-1.),-pos.z*.35,1.);
  }`;
  const fs=shared+`
  in vec2 uv;
  in vec3 normal;
  in vec2 local;
  in vec4 detail;
  in float glow;
  flat in float part;
  out vec4 color;
  float stripe(float n,float w){
    return 1.-smoothstep(0.,max(1e-5,fwidth(n)*w),abs(fract(n+.5)-.5));
  }
  vec3 category(float c){
    if(c==0.||c==255.)return vec3(.62);
    if(c==17.)return vec3(.065,.14,.29);
    if(c<=5.)return vec3(.015,.43,.43)+vec3(.012,.023,.014)*c;
    if(c<=7.)return vec3(.79,.48,.24);
    if(c<=10.)return vec3(.82,.77,.43);
    if(c==11.)return vec3(.33,.73,.87);
    if(c==13.)return vec3(.94,.18,.14);
    if(c==15.)return vec3(.86,.93,.98);
    if(c==16.)return vec3(.92,.70,.57);
    return vec3(.98,.46,.16);
  }
  void main(){
    if(pass==2){
      float v=length(gl_PointCoord-.5);
      if(v>.5)discard;
      if(glow<0.){
        float a=(1.-smoothstep(.08,.50,v))*(1.-smoothstep(.30,.72,1.-view.x));
        color=vec4(mix(vec3(1.,.99,.80),vec3(1.,.24,.04),smoothstep(.04,.135,v))*a,a);
        return;
      }
      vec3 ink=mix(vec3(.23,.31,.48),vec3(.96,.42,.18),control.y);
      vec3 c=mix(ink,vec3(1.,.24,.055),exp(-glow*16.));
      float a=clamp(.36+exp(-glow*35.),0.,1.)*(1.-smoothstep(.72,.996,1.-view.x));
      color=vec4(c*a,a);
      return;
    }
    vec3 N=normalize(normal);
    if(N.z<0.)discard;
    if(pass==3){
      vec2 p=vec2(fract(uv.x),clamp(uv.y,0.,.99999));
      int id=int(p.y*720.)*1440+int(p.x*1440.);
      color=vec4(float(id&255),float((id>>8)&255),float(id>>16),part+1.)/255.;
      return;
    }
    float time=scene.w;
    float range=distance(local,pointer.xy)/clamp(min(screen.x,screen.y),300.,760.);
    float lens=pointer.z*(1.-smoothstep(.095,.15,range));
    float marker=abs(distance(local,camera.xy)-9.);
    float rim=pointer.z*(1.-smoothstep(.0002,.002,abs(range-.123)));
    float d=local.x/screen.x+.13*(local.y/screen.y-.5)-control.x;
    float sweep=exp(-abs(d)*62.);

    float mixLens=max(lens,max(0.,control.w));
    float reveal=smoothstep(-.012,.012,d);
    float terrain=scene.x>0.?1.-reveal:1.;
    float cover=scene.y>0.?1.-reveal:0.;
    float tilt=control.z;
    if(tilt<.5){terrain=mix(terrain,1.,mixLens);cover=max(cover,-control.w);}
    else if(tilt<1.5)cover=max(cover,mixLens);
    else cover*=1.-max(0.,control.w);
    if(tilt>=1.5)rim=0.;
    float sun=dot(N,vec3(-.54,-.51,.68))*.46+.58;
    float edge=pow(1.-max(0.,N.z),2.);
    float meridian=uv.x*2.*PI;
    float signal=sin(meridian*2.+uv.y*4.-time*.74);
    float path=uv.y-.42-.20*sin(meridian+time*.18);
    float comet=fract(.785+time*.024-uv.x);
    float wake=exp(-abs(path)*100.)*exp(-comet*14.);
    float wave=exp(-abs(sin(uv.x*PI+uv.y*1.6-time*.25))*19.);
    if(pass==1){
      float kind=detail.y;
      float phase=.55+.45*sin(glow*55.+time*2.5);
      float dist=length(gl_PointCoord-.5);
      float sparkle=step(.955,glow)*phase;
      float a=(1.-smoothstep(.10,.50,dist))*clamp(.16+sparkle*1.7+wave*.47+lens*.7,0.,1.);
      a*=mix(1.,.0,terrain)*(1.-cover*.8);
      if(kind==17.)a*=.08+.68*wave+1.5*wake+.32*lens;
      vec3 co=mix(vec3(.32,.8,1.),vec3(1.,.68,.29),step(.64,glow)*step(kind,16.));
      if(kind==13.||kind==12.)co=vec3(1.,.59,.23);
      co+=vec3(.45)*sparkle;
      color=vec4(co*a,a);
      return;
    }
    float land=typeAt(uv);
    float h=heightAt(uv);
    float z=h*abs(h)/1.6384;
    float water=land==17.?1.:0.;
    float grain=rnd(floor(local*screen.z))-.5;
    vec2 dp=vec2(1./1440.,1./720.);
    float dx=heightAt(uv+vec2(dp.x,0.))-heightAt(uv-vec2(dp.x,0.));
    float dy=heightAt(uv+vec2(0.,dp.y))-heightAt(uv-vec2(0.,dp.y));
    float slope=dot(normalize(vec3(dx,dy,21.)),vec3(.62,.51,.59));
    float bathy=clamp(-z/5600.,0.,1.);
    float mountain=smoothstep(50.,4200.,z);
    vec3 deep=mix(vec3(.048,.14,.30),vec3(.012,.026,.105),bathy);
    deep+=vec3(.012,.065,.12)*(slope-.15);
    deep+=vec3(.0,.17,.26)*exp(-abs(z)*.0035);
    vec3 dry=mix(vec3(.08,.37,.57),vec3(.40,.78,.87),smoothstep(-30.,1600.,z));
    if(land==16.||land==7.)dry=mix(dry,vec3(.86,.45,.19),.72);
    if(land==15.)dry=vec3(.57,.80,.98);
    if(land==12.||land==13.||land==14.)dry=mix(dry,vec3(1.,.53,.18),.66);
    dry=mix(dry,vec3(1.,.92,.72),mountain);
    dry*=.40+.80*max(-.29,slope);
    vec3 c=mix(dry,deep,water)*(.48+.63*sun);
    float latlon=max(stripe(uv.x*24.,.80),stripe(uv.y*12.,.80));
    float lines=stripe(z/550.,.72);
    c+=vec3(.24,.68,1.)*(.15*latlon+.11*lines+.64*edge+.22*wave+1.1*wake);
    c+=vec3(.05,.27,.37)*max(0.,signal)*.35;
    c+=grain*(.064+.25*(1.-water));
    float bright=clamp(.8*slope+.27,0.,1.);
    vec3 rock=mix(vec3(.115,.18,.31),vec3(.96,.90,.74),bright);
    rock=mix(rock,vec3(.96,.32,.13),mountain*.78);
    vec3 sea=mix(vec3(.80,.91,.94),vec3(.29,.57,.79),bathy)*(.90+.16*slope);
    vec3 dem=mix(rock,sea,water)*(.83+.18*sun);
    dem*=1.-.215*lines-.14*latlon;
    dem+=grain*.071;
    if(pass==4){
      color=vec4(mix(dem,vec3(.85,.94,1.),.24),1.);
      return;
    }
    vec3 classes=category(land)*(.93+.12*slope)+grain*.11;
    if(water>.5){
      // Bathymetric contours trail off into the same paper as the text.
      vec3 paper=mix(vec3(1.),vec3(.071,.082,.11),control.y);
      vec3 tint=mix(vec3(.20,.47,.64),vec3(.28,.60,.79),control.y);
      float density=.056+.108*bathy+.12*latlon+.145*lines+.05*slope+.048*grain;
      float outline=smoothstep(0.,.1,min(uv.x,1.-uv.x))*smoothstep(0.,.105,uv.y);
      classes=mix(classes,mix(paper,tint,density*outline),1.-smoothstep(.005,.39,view.x));
    }else if(land==15.){
      classes=mix(classes,vec3(.71,.82,.88),.68*(1.-view.x));
    }
    // Keep the identical land-cover colors underneath all ten generations.
    if(water<.5)classes=mix(classes,mix(vec3(1.),vec3(.071,.082,.11),control.y),.38*(1.-view.x));
    vec3 result=mix(mix(c,dem,terrain),classes,cover);
    result=mix(result,vec3(1.,.22,.035),.48*sweep+.52*(1.-smoothstep(.0003,.002,abs(d))));
    result+=rim*vec3(.92,.41,.17);
    result=mix(result,vec3(.03,.07,.19),screen.w*(1.-smoothstep(1.6,2.7,marker)));
    result=mix(result,vec3(1.,.99,.87),screen.w*(1.-smoothstep(.65,1.45,marker)));
    // Break the lower edge into fine dots where the biography begins.
    if(camera.z>.2){
      float fade=smoothstep(0.,1.,1.-(foot-local.y)/min(185.,screen.y*.24));
      vec2 mark=fract(local/3.1)-.5;
      float grainEdge=smoothstep(.12,.42,length(mark));
      float dissolve=camera.z*fade*(.38+.42*grainEdge+.20*grain);
      result=mix(result,mix(vec3(1.),vec3(.071,.082,.11),control.y),dissolve);
    }
    color=vec4(result,1.);
  }`;
  const program=gl.createProgram();
  for(const [type,src] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){
    const shader=gl.createShader(type);
    gl.shaderSource(shader,src);gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program,shader);gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RG8,1440,720,0,gl.RG,gl.UNSIGNED_BYTE,grid);
  for(const [key,value] of [[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,key,value);
  const loc=name=>gl.getUniformLocation(program,name);
  const u=Object.fromEntries(['us','foot','camera','view','scene','screen','pointer','control','pass'].map(k=>[k,loc(k)]));
  // Separate edge vertices let one cell move without stretching its neighbour.
  const steps=matchMedia('(max-width:650px)').matches?5:8;
  const verts=[],idx=[];
  for(let j=0;j<24;j++)for(let i=0;i<48;i++){
    let bx=i>>2;
    if(j%4===1&&i%4===0&&bx>0)bx--;
    if(j%4===3&&i%4===3&&bx<11)bx++;
    const tile=(j>>2)*12+bx;
    for(let y=0;y<=steps;y++)for(let x=0;x<=steps;x++){
      let k=verts.length/3;
      verts.push((i+x/steps)/48,(j+y/steps)/24,tile);
      if(x<steps&&y<steps)idx.push(k,k+1,k+steps+1,k+steps+1,k+1,k+steps+2);
    }
  }
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(verts),gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint32Array(idx),gl.STATIC_DRAW);
  gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);
  gl.disable(gl.DITHER);
  const pixel=new Uint8Array(4);
  const surface=pass=>{
    gl.uniform1i(u.pass,pass);
    gl.drawElements(gl.TRIANGLES,idx.length,gl.UNSIGNED_INT,0);
  };
  const paintField=makeField(gl);
  return function draw(v){
    const {w,h,res,bend,pan,scale,pitch,night,cover,gap,time,x,y,over,part,scan,dark,step,focus,pick}=v;
    gl.viewport(0,0,canvas.width,canvas.height);
    if(v.field?.opacity===1){
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      paintField(v);gl.useProgram(program);return
    }
    gl.uniform1f(u.us,v.us);
    gl.uniform1f(u.foot,v.foot);
    gl.uniform4f(u.camera,v.cx,v.cy,v.sky,v.horizon);
    gl.uniform4f(u.view,bend,pan,scale,pitch);
    gl.uniform4f(u.scene,night,cover,gap,time);
    gl.uniform4f(u.pointer,x,y,over,part);
    gl.uniform4f(u.screen,w,h,res,v.marker);
    gl.uniform4f(u.control,scan,dark,step,focus);
    let hit;
    if(pick){
      const ix=Math.floor(x*res),iy=canvas.height-1-Math.floor(y*res);
      gl.enable(gl.SCISSOR_TEST);gl.scissor(ix,iy,1,1);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      surface(3);
      gl.readPixels(ix,iy,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
      gl.disable(gl.SCISSOR_TEST);
      hit={id:pixel[0]+pixel[1]*256+pixel[2]*65536,part:pixel[3]-1};
    }
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    surface(0);
    if(gap>0)surface(4);
    gl.disableVertexAttribArray(0);
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    if(night>.01){
      gl.uniform1i(u.pass,1);gl.blendFunc(gl.ONE,gl.ONE);
      const n=w<490?580:890;
      gl.drawArrays(gl.POINTS,0,n*n/2);
    }
    if(bend>.25&&v.us<1){
      gl.uniform1i(u.pass,2);
      gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.POINTS,0,721);
    }
    gl.disable(gl.BLEND);gl.depthMask(true);gl.enableVertexAttribArray(0);
    if(v.field){paintField(v);gl.useProgram(program)}
    return hit;
  };
}
