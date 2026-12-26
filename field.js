'use strict';
// All dimensions below refer to ground distances in metres. The paper prints
// centres to four decimal places. Footprints were registered approximately
// against the reference panels and are for display, not geodetic sampling.
const fields=[
  {id:9,lat:35.9374,lon:-86.0166,span:11882.48,extent:[7208,6917],rmse:['14.87','5.76'],region:2},
  {id:8,lat:40.4209,lon:-90.3314,span:11172.80,extent:[6798,6931],rmse:['7.36','3.44'],region:4},
  {id:7,lat:33.7564,lon:-116.9664,span:12201.66,extent:[7643,7152],rmse:['1.20','0.85'],region:7}
];
function makeField(gl){
  const common=`#version 300 es
  precision highp float;
  precision highp int;
  uniform sampler2D heights;
  uniform sampler2D beforeMap;
  uniform sampler2D afterMap;
  uniform vec4 stage; // width, height, projected focus
  uniform vec4 map; // pixels / ground metre, local tile span, printed width, height
  uniform vec4 zoom; // opacity, relief, error opacity, split
  uniform vec4 mode; // dark, narrow, exaggeration, grid
  uniform vec4 levels; // ground spans in screen pixels
  uniform vec3 fades;
  float field(vec2 xy,int i){
    vec2 uv=clamp(xy/levels[i]+.5,vec2(.001),vec2(.999));
    return textureLod(heights,.5*(uv+vec2(i%2,i/2)),0.).r;
  }
  float heightAt(vec2 xy){
    // Blend adjacent levels at the same geographic location.
    float d=max(abs(xy.x),abs(xy.y));
    if(fades.z>0.)return mix(field(xy,2),field(xy,3),fades.z*(1.-smoothstep(.39,.50,d/levels.w)));
    if(fades.y>0.)return mix(field(xy,1),field(xy,2),fades.y*(1.-smoothstep(.39,.50,d/levels.z)));
    return mix(field(xy,0),field(xy,1),fades.x*(1.-smoothstep(.39,.50,d/levels.y)));
  }
  `;
  const vs=common+`
  out vec2 local;
  out vec2 pixel;
  void main(){
    int n=int(mode.w),k=gl_VertexID,step=2*(n+1)+2;
    int row=k/step,col=clamp(k%step-1,0,2*n+1);
    vec2 st=vec2(col/2,row+col%2)/mode.w;
    local=(st*vec2(1.,1.48)-vec2(0.,.24))*stage.xy-stage.zw;
    float z=heightAt(local);
    float amp=zoom.y*min(stage.y,stage.x)*mode.z;
    pixel=stage.zw+vec2(local.x,local.y*(1.-.15*zoom.y)-(z-.5)*amp);
    gl_Position=vec4((pixel/stage.xy*2.-1.)*vec2(1.,-1.),-local.y/stage.y*.35,1.);
  }`;
  const fs=common+`
  in vec2 local;
  in vec2 pixel;
  out vec4 color;
  void main(){
    vec2 uv=local/(map.zw*map.x)+.5;
    vec2 st=pixel/stage.xy;
    float z=heightAt(local);
    float unit=max(.8,min(stage.x,stage.y)/540.);
    float dx=heightAt(local+vec2(unit,0))-heightAt(local-vec2(unit,0));
    float dy=heightAt(local+vec2(0,unit))-heightAt(local-vec2(0,unit));
    vec3 norm=normalize(vec3(-dx,-dy,.032));
    float light=dot(norm,normalize(vec3(-.58,-.54,.75)));
    float shade=clamp(.88+.37*(light-.35),.50,1.17);
    vec3 ground=mix(vec3(.36,.55,.61),vec3(.79,.81,.72),smoothstep(.0,.52,z));
    ground=mix(ground,vec3(.87,.74,.55),smoothstep(.42,.74,z));
    ground=mix(ground,vec3(1.,.98,.93),smoothstep(.69,1.,z));
    float contour=z*15.;
    float line=1.-smoothstep(0.,max(.015,fwidth(contour)*1.2),abs(fract(contour)-.5));
    ground*=shade*(1.-.13*line);
    vec2 edge=abs(uv-.5);
    float dist=length(pow(edge,vec2(5.)));
    dist=pow(dist,.20);
    float footprint=1.-smoothstep(.385,.50,dist);
    float cut=stage.z+(zoom.w-.5)*map.x*map.z;
    float side=smoothstep(-1.,1.,pixel.x-cut);
    vec3 sampleColor=mix(texture(beforeMap,uv).rgb,texture(afterMap,uv).rgb,side);
    float weight=smoothstep(.03,.5,max(sampleColor.r,sampleColor.b)-min(sampleColor.r,sampleColor.b));
    vec3 neutral=mix(ground,vec3(.945,.94,.91)*shade,.74*zoom.z);
    vec3 measured=mix(neutral,sampleColor*(.33+.67*shade),.42+.56*weight);
    vec3 result=mix(neutral,measured,footprint*zoom.z);
    float wide=1.-mode.y;
    float inArea=1.-smoothstep(.5,.82,dist);
    float sweep=(1.-smoothstep(.5,1.6,abs(pixel.x-cut)))*footprint*zoom.z;
    result=mix(result,vec3(.08,.115,.14),sweep);
    float margin=1.-smoothstep(.37,.50,max(abs(local.x),abs(local.y))/levels[0]);
    float border=wide*smoothstep(.46,.69,st.x);
    float vertical=mode.y*(smoothstep(.59,.76,st.y)+1.-smoothstep(.13,.24,st.y));
    float fog=max(border,vertical);
    float fade=mix(.82*(1.-inArea),0.,1.-zoom.y);
    vec3 paper=mix(vec3(1.),vec3(.071,.082,.11),mode.x);
    result=mix(result,paper,max(fade,fog));
    float alpha=zoom.x*margin;
    color=vec4(result*alpha,alpha);
  }`;
  const pg=gl.createProgram();
  for(const [type,src] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){
    const sh=gl.createShader(type);
    gl.shaderSource(sh,src);gl.compileShader(sh);
    if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));
    gl.attachShader(pg,sh);gl.deleteShader(sh);
  }
  gl.linkProgram(pg);
  if(!gl.getProgramParameter(pg,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(pg));
  const at=key=>gl.getUniformLocation(pg,key);
  const cached=new Map();
  const uniforms=['heights','beforeMap','afterMap','stage','map','zoom','mode','levels','fades'];
  const u=Object.fromEntries(uniforms.map(k=>[k,at(k)]));
  const vao=gl.createVertexArray();
  return function paint(v){
    const {field:f,w,h,dark}=v;
    const id=f.site.id;
    gl.useProgram(pg);gl.bindVertexArray(vao);
    const images=f.images;
    const textures=cached.get(id)||images.map(()=>gl.createTexture());
    for(let i=0;i<3;i++){
      gl.activeTexture(gl.TEXTURE1+i);
      gl.bindTexture(gl.TEXTURE_2D,textures[i]);
      if(!cached.has(id)){
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);
        gl.texImage2D(gl.TEXTURE_2D,0,i?gl.RGB:gl.R8,i?gl.RGB:gl.RED,gl.UNSIGNED_BYTE,images[i]);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        for(const edge of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,edge,gl.CLAMP_TO_EDGE);
      }
      gl.uniform1i(u[uniforms[i]],1+i)
    }
    cached.set(id,textures);gl.activeTexture(gl.TEXTURE0);
    const n=f.small?146:216,span=f.site.span*f.scale;
    const widths=[610*512/1536,610*64/1536,610*8/1536,1].map(x=>x*span);
    const size=Math.min(Math.max(w*.92,h*.85),Math.min(w,h)*1.19);
    gl.uniform4f(u.stage,w,h,f.x,f.y);
    gl.uniform4f(u.map,f.scale,f.site.span,...f.site.extent);
    gl.uniform4f(u.zoom,f.opacity,f.relief,f.error,f.split);
    gl.uniform4f(u.mode,dark,Number(f.small),id===7?.105:id===8?.051:.072,n);
    gl.uniform4fv(u.levels,widths);
    gl.uniform3fv(u.fades,widths.slice(1).map((sizePx,i)=>ramp(sizePx/size,.53,i===2?1.07:1.19)));
    gl.clear(gl.DEPTH_BUFFER_BIT);gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,(2*(n+1)+2)*n);
    gl.disable(gl.BLEND);gl.bindVertexArray(null)
  }
}
