'use strict';
const root=document.documentElement,canvas=document.querySelector('#landscape');
const btn=document.querySelector('#motion'),mode=document.querySelector('#theme');
const caption=document.querySelector('#map-caption'), sample=document.querySelector('#sample');
const sections=[...document.querySelectorAll('.chapter')];
const reduce=matchMedia('(prefers-reduced-motion: reduce)');
const mobile=matchMedia('(max-width:900px)');
const clamp=t=>Math.max(0,Math.min(1,t));
const ease=t=>clamp(t)**2*(3-2*clamp(t));
const ramp=(val,a,b)=>ease((val-a)/(b-a));
const classes=['No data','Evergreen needleleaf','Evergreen broadleaf','Deciduous needleleaf','Deciduous broadleaf','Mixed forest','Closed shrubland','Open shrubland','Woody savanna','Savanna','Grassland','Wetland','Cropland','Urban','Cropland mosaic','Snow / ice','Barren','Water'];
classes[255]="Unclassified";
let draw,grid,visible=true,paused=reduce.matches,raf=0,time=0,last=0;
let w,h,res,stops=[],target=0,p=0,pan=.294,pitch=.31,free=0;
let preview=0,previewGoal=0,x=-100,y=-100,part=-1,lens=0,hover=false,dirty=true,pickAt=0,drag=null,dragged=false;
let low=0,quality=1,hold=null,curl=0,mapWidth=0,mapY=0;
let originX=0,originY=0,radius=0;
const figure=canvas.closest('figure');
const bio=document.querySelector('.bio'),nameplate=document.querySelector('h1');
const terrainText=sections[1].querySelector('.paper-text');
const worldText=sections[2].querySelector('.paper-text');
const worldTitle=sections[2].querySelector('.world-heading');
const lerp=(a,b,t)=>a+(b-a)*t;
let horizonY,footY,reliefY,worldTop,worldBottom,frame,maskKey,endY,reliefBottom;
// The colored dots are measured test-cell changes, independent of the MODIS texture.
const driftCanvas=document.querySelector('#drift');
const ink=driftCanvas.getContext('2d');
const detailLine=document.querySelector('#cell-detail');
const counter=document.querySelector('#gen'),oa=document.querySelector('#oa'),ece=document.querySelector('#ece');
const records=new DataView(Uint8Array.from(atob(cellSeries),c=>c.charCodeAt(0)).buffer);
const byCell=new Map();
for(let offset=0;offset<records.byteLength;offset+=22){
  const id=records.getUint16(offset,true);
  const north=1-(Math.floor(id/120)+.5)/30;
  const east=((id%120+.5)/120-.5)*(1-.39*north*north);
  const values=Array.from({length:10},(_,g)=>records.getUint16(offset+2+2*g,true)/100);
  byCell.set(id,{east,north,values});
}
let stillKey='',runway=0,generation=0,shown=-1,progress=0,selected=-1,paintKey='';
function reportCell(){
  const values=byCell.get(selected)?.values;
  if(!values)return;
  const initial=values[0].toFixed(1),current=values[generation].toFixed(1);
  sample.textContent='Cell confidence '+initial+'% → '+current+'%';
}
function showExperiment(active){
  driftCanvas.hidden=!active;
  if(shown!==generation){
    shown=generation;
    counter.textContent=generation;
    oa.textContent=experiment[generation][0].toFixed(1)+'%';
    ece.textContent=experiment[generation][1].toFixed(2)+'%';
    if(selected>=0)reportCell();
  }
  const cue=generation===9?'Scroll back to compare ↑':'Scroll through generations ↓';
  const readout=hover&&part>=0&&p>=1.91?sample.textContent:cue;
  if(detailLine.textContent!==readout)detailLine.textContent=readout;
  if(!active)return;
  const dark=root.dataset.theme==='dark';
  const key=[progress.toFixed(2),selected,dark,mapWidth.toFixed(1),mapY.toFixed(1)].join('/');
  if(key===paintKey)return;
  paintKey=key;
  ink.setTransform(res,0,0,res,0,0);
  ink.clearRect(0,0,w+1,h+1);
  const prev=Math.floor(progress),next=Math.min(9,prev+1);
  const maxR=Math.max(1.85,mapWidth/238);
  // Animate only the transition between adjacent measured generations.
  for(const [id,cell] of byCell){
    const values=cell.values;
    const shift=lerp(values[prev],values[next],progress-prev)-values[0];
    const mag=Math.abs(shift);
    if(mag<.01&&selected!==id)continue;
    const px=w/2+cell.east*mapWidth;
    const py=mapY+cell.north*mapWidth/4.56;
    const r=Math.min(1.28,Math.sqrt(mag/12))*maxR;
    if(r>.13){
      ink.beginPath();
      ink.arc(px,py,r,0,2*Math.PI);
      ink.globalAlpha=Math.min(.95,.36+mag*.14);
      ink.strokeStyle='white';
      ink.lineWidth=Math.min(1.1,r*.46);
      ink.stroke();
      ink.fillStyle=shift>0?(dark?'#ff6179':'#c32742'):(dark?'#719fff':'#2940ba');
      ink.fill();
    }
    if(selected===id){
      ink.globalAlpha=1;
      ink.beginPath();ink.arc(px,py,Math.max(7,r+3),0,2*Math.PI);
      ink.strokeStyle='white';ink.lineWidth=3.5;ink.stroke();
      ink.strokeStyle='#141c33';ink.lineWidth=1.7;ink.stroke()
    }
  }
  ink.globalAlpha=1;
}

// Compare the same three published LOEO columns for any held-out region.
const cases=document.querySelector('.cases');
const select=document.querySelector('#region'),counts=document.querySelector('#site-count');
const errors=[...document.querySelectorAll('.errors strong')];
const sliders=[...cases.querySelectorAll('.comparison input')];
let caseTop=0,chosen=8,nearby=8,reported=-1,sitesActive=false,sitePaint='';
for(const i of [8,0,1,2,3,4,5,6,7])select.add(new Option(regions[i][0],String(i)));
function displayRegion(id){
  if(reported===id)return;
  reported=id;
  select.value=String(id);
  const metrics=regions[id].slice(2);
  const n=id===8?studySites.length:studySites.filter(site=>site[2]===id).length;
  counts.textContent=n+' sites';
  errors.forEach((el,i)=>{
    el.textContent=metrics[i].toFixed(2)+' m';
    el.parentElement.classList.toggle('best',metrics[i]===Math.min(...metrics))
  })
}
displayRegion(8);
select.closest(".site-results").classList.add("ready");
select.onchange=()=>{hover=false;chosen=Number(select.value);nearby=8;followRegion(chosen);displayRegion(chosen);request()};
const aim=document.querySelector('#target-site');
const flight=cases.querySelector('.flight'),locationSelect=document.querySelector('#location');
const wipe=document.querySelector('#wipe'),scrub=cases.querySelector('.scrub');
const baseline=document.querySelector('#source-error'),model=document.querySelector('#model-error');
let field=fields[0],travel=0,travelTarget=0,splitOverride=null,manualAt=0,hasField=false;
fields.forEach(site=>{
  site.images=['surface-'+site.id,'isprs-'+site.id+'-glo','isprs-'+site.id+'-ae'].map(name=>{
    const im=cases.querySelector('img[data-field="'+name+'"]');
    im.loading='eager';
    im.addEventListener('load',()=>{request()});
    return im
  })
});
function chooseField(site){
  field=site;locationSelect.value=String(field.id);
  baseline.textContent=field.rmse[0]+' m';model.textContent=field.rmse[1]+' m';
  request()
}
function followRegion(group){
  const match=fields.find(item=>item.region===group);
  chooseField(match||fields[0])
}
locationSelect.onchange=()=>chooseField(fields.find(item=>item.id===Number(locationSelect.value)));
for(const el of [wipe,locationSelect])el.onfocus=()=>{
  if(travel<1.9||travel>3.3)document.querySelector('#terrain-errors').scrollIntoView({behavior:'instant'})
};
wipe.oninput=()=>{manualAt=travel;splitOverride=Number(wipe.value)/100;request()};
wipe.onkeydown=e=>{if(e.key==='Escape'){splitOverride=null;request()}};
function localView(small,scale,cx,cy){
  const t=travel;
  const active=t>.001&&t<4.08;
  if(!active&&!hasField)return null;
  hasField=active;
  if(!active)aim.style.opacity=0;
  const entering=ramp(t,.06,1.84),leaving=ramp(t,3.39,4.08);
  const f=entering*(1-leaving);
  const flightOpacity=ramp(t,1.01,1.57)*(1-ramp(t,3.34,3.74));
  const show=ramp(t,1.78,2.07)*(1-ramp(t,3.28,3.53));
  flight.style.opacity=flightOpacity;
  flight.classList.toggle('active',flightOpacity>.7);
  flight.classList.toggle('comparing',show>.5);
  if(t<1.48||t>3.66||Math.abs(t-manualAt)>.56)splitOverride=null;
  if(!active||!field.images.every(im=>im.naturalWidth))return null;
  const automatic=reduce.matches?.5:lerp(1,0,ramp(t,2.01,3.16));
  const split=splitOverride===null?automatic:lerp(splitOverride,automatic,ramp(Math.abs(t-manualAt),.04,.56));
  const focus=ramp(f,0,.23);
  const site=field;
  const lat=site.lat*degree,lon=(site.lon-usLongitude)*degree,ref=usLatitude*degree;
  const dx=Math.cos(lat)*Math.sin(lon);
  const dy=Math.sin(ref)*Math.cos(lat)*Math.cos(lon)-Math.cos(ref)*Math.sin(lat);
  const x=lerp(cx+dx*scale,w*(small?.5:.315),focus);
  const y=lerp(cy+dy*scale,h*(small?.435:.5),focus);
  const lock=reduce.matches?0:ramp(t,.04,.24)*(1-ramp(t,1.24,1.55));
  aim.style.cssText='left:'+x+'px;top:'+y+'px;opacity:'+lock;
  const width=small?Math.min(w*.985,h*.57):Math.min(w*.535,h*.93);
  const dest=width/site.extent[0];
  const start=scale/6371000;
  const pxPerMetre=reduce.matches?dest:start*Math.pow(dest/start,f);
  const relief=reduce.matches?0:ramp(f,.64,.97);
  const opacity=reduce.matches?flightOpacity:ramp(f,.18,.44);
  const error=ramp(t,1.6,2.01)*(1-ramp(t,3.34,3.61));
  const share=Math.round(split*100);
  wipe.value=String(share);
  wipe.setAttribute('aria-valuetext',share+'% GLO-30, '+(100-share)+'% AlphaEarth');
  const grab=splitOverride===null?show*ramp(split,0,.07)*(1-ramp(split,.93,1)):show;
  scrub.style.cssText='--x:'+x+'px;--y:'+y+'px;--size:'+width+'px;--high:'+width*site.extent[1]/site.extent[0]*.86+'px;--share:'+100*split+'%;--show:'+grab;
  return {site,images:site.images,x,y,dx,dy,focus,small,scale:pxPerMetre,opacity,relief,error,split,amt:f}
}

// Plain image comparisons stay available when WebGL is disabled.
for(const slider of sliders)slider.oninput=()=>slider.parentElement.style.setProperty('--split',slider.value+'%');
const degree=Math.PI/180;
const usLongitude=-98.5,usLatitude=38.6;
// Orthographic projection matching the camera and the zero-exaggeration
// geometry while the study is in focus. Rows report group-level errors.
const locations=studySites.map(([lon,lat,group])=>{
  const phi=lat*degree,dl=(lon-usLongitude)*degree,center=usLatitude*degree;
  return [Math.cos(phi)*Math.sin(dl),
    Math.sin(center)*Math.cos(phi)*Math.cos(dl)-Math.cos(center)*Math.sin(phi),group]
});
function nearestSite(){
  let min=mobile.matches?21:16,found=8;
  for(const [dx,dy,k] of locations){
    const dist=Math.hypot(originX+radius*dx-x,originY+radius*dy-y);
    if(dist<min){found=k;min=dist}
  }
  return found
}
function drawSites(opacity){
  driftCanvas.hidden=false;
  nearby=hover&&sitesActive?nearestSite():8;
  const group=nearby===8?chosen:nearby;
  displayRegion(group);
  const key=[group,w,h,opacity.toFixed(3),originX,originY,radius].join('/');
  if(sitePaint===key)return;
  sitePaint=key;paintKey='';
  ink.setTransform(res,0,0,res,0,0);
  ink.clearRect(0,0,w+1,h+1);
  const dot=Math.min(5,Math.max(3,w*.0032));
  for(const [dx,dy,k] of locations){
    const on=group===8||k===group;
    ink.globalAlpha=(on?1:.42)*opacity;
    ink.beginPath();
    ink.arc(originX+dx*radius,originY+dy*radius,on&&group!==8?dot*1.48:dot,0,Math.PI*2);
    ink.fillStyle=on?'#ce3616':'#203653';ink.fill();
    ink.lineWidth=1.35;ink.strokeStyle='#fff';ink.stroke();
  }
  ink.globalAlpha=1
}

function layout(){
  const localTop=(el,i)=>el.getBoundingClientRect().top+scrollY-stops[i];
  footY=localTop(bio,0);
  horizonY=localTop(nameplate,0)+nameplate.offsetHeight*.92;
  reliefY=localTop(terrainText,1);
  reliefBottom=reliefY+terrainText.offsetHeight;
  endY=stops[2]+sections[2].offsetHeight-h;
  const articleTop=sections[2].getBoundingClientRect().top;
  worldTop=worldTitle.getBoundingClientRect().bottom-articleTop;
  worldBottom=worldText.getBoundingClientRect().top-articleTop;
  runway=parseFloat(getComputedStyle(document.querySelector('#papers'),'::after').height)||0;
  paintKey='';sitePaint='';stillKey='';
  maskKey=null;
}
// Dissolve the mapped surface into the paper around live text, including
// during scroll. Bounds are measured after font and viewport changes.
function frameScene(){
  // Let the map exit with its article, even when the citation exceeds one screen.
  const lift=Math.max(0,Math.min(endY-stops[2],scrollY-stops[2]-runway));
  figure.style.transform=lift?'translateY(-'+lift+'px)':'';
  const top=Math.min(scrollY,stops[2]);
  const key=[Math.round(top),Math.round(p*200),mobile.matches].join('/');
  if(key===maskKey)return;
  maskKey=key;
  const small=mobile.matches;
  const band=small?Math.min(125,h*.14):h*.17;
  const rise=footY-top;
  const second=stops[1]-top;
  const third=stops[2]-top;
  const bottom=third+worldBottom;
  const fades=[];
  function clearBand(a,b,r){
    if(a-r>h||b+r<0)return;
    fades.push('linear-gradient(black '+(a-r)+'px,rgba(0,0,0,.05) '+a+'px,rgba(0,0,0,.04) '+b+'px,black '+(b+r)+'px)')
  }
  clearBand(rise+3,second,band);

  if(small)clearBand(second+reliefY+6,second+reliefBottom+8,band);
  else {
    const fade=1-ramp((second+reliefY)/h,.94,1.22);
    const reveal=ramp((second+reliefBottom)/h,-.18,.12);
    const weight=fade*reveal;
    if(weight>0)fades.push('linear-gradient(to right, black 29%,rgba(0,0,0,'+(1-weight*.9)+') 54%,rgba(0,0,0,'+(1-weight)+') 73%)')
  }
  clearBand(third+worldTop-worldTitle.offsetHeight-4,third+worldTop,lerp(90,20,ramp(p,1.72,1.96)));
  clearBand(bottom,third+sections[2].offsetHeight,lerp(90,18,ramp(p,1.72,1.96)));
  if(!small&&Math.abs(p-1)<.25&&top<caseTop-h*.4)fades.push('linear-gradient(black 82%,rgba(0,0,0,'+(.04+.96*ramp(Math.abs(p-1),.035,.25))+') 96%)');
  canvas.style.maskImage=fades.join(',')||'none';
  if(frame!==Math.round(p)){frame=Math.round(p);figure.dataset.frame=frame}
  const travel=Math.min(...stops.map((s,i)=>Math.abs(s-top+((i!==1||small)?Math.max(0,sections[i].offsetHeight-h):0))));
  const opacity=top>=stops[2]?1:1-ramp(travel/h,.025,.145);
  caption.parentElement.style.opacity=opacity;
  btn.style.opacity=opacity;
  btn.style.pointerEvents=opacity>.2?'auto':'none';
  btn.tabIndex=opacity>.2?0:-1;
}
// Invert the curved meridians in atlas.js in CSS pixels for both
// the lens and the hold gesture, independent of GPU pixel density.
function mapCell(px,py){
  const v=2.28*(py-mapY)/mapWidth+.5;
  const u=(px-w/2)/(mapWidth*(1-.39*(2*v-1)**2))+.5;
  if(!mapWidth||u<0||u>=1||v<0||v>=1)return {part:-1};
  return {part:0,id:Math.floor(v*720)*1440+Math.floor(u*1440)}
}
function foldHere(px,py){
  if(p<1.91||curl>0)return;
  const hit=mapCell(px,py);
  if(hit.part<0)return;
  const col=hit.id%1440,row=Math.floor(hit.id/1440);
  hold={pan:(col+.5)/1440-.5,tilt:(.5-(row+.5)/720)*Math.PI,active:true};
  inspect(hit);
  request()
}
function unfold(){
  if(hold){hold.active=false;dirty=true;request()}
}
function request(){if(draw&&visible&&!document.hidden&&!raf)raf=requestAnimationFrame(tick)}
function measure(){
  w=canvas.clientWidth;h=canvas.clientHeight;
  res=Math.min(1.85,devicePixelRatio,Math.sqrt(1550000/(w*h)))*quality;
  canvas.width=Math.round(w*res);canvas.height=Math.round(h*res);
  stops=sections.map(el=>Math.max(0,el.getBoundingClientRect().top+scrollY));
  // The last article is pinned during its ten-generation sequence.
  caseTop=cases.getBoundingClientRect().top+scrollY;
  stops[2]=caseTop+cases.getBoundingClientRect().height;
  driftCanvas.width=canvas.width;driftCanvas.height=canvas.height;
  stops[0]=0;layout();
  movePage();
}
function movePage(){
  const [_,a,b]=stops;
  if(hold)unfold();
  if(canvas===document.activeElement)previewGoal=0;
  generation=Math.round(9*clamp((scrollY-b)/Math.max(runway*.94,1)));
  travelTarget=clamp((scrollY-caseTop+h)/(b-caseTop+h))*4.4;
  const start=b-h*.46;
  target=scrollY<a?clamp(scrollY/a):1+clamp((scrollY-start)/(b-start));
  if(reduce.matches||Math.abs(p-target)>.9)p=target;
  if(reduce.matches||Math.abs(travelTarget-travel)>1.4)travel=travelTarget;
  dirty=true;request();
}
function playback(){
  const label=paused?'Play animation':'Pause animation';
  btn.title=label;btn.setAttribute('aria-label',label);btn.classList.toggle('paused',paused);
  last=0;request()
}
btn.onclick=()=>{paused=!paused;playback()};
reduce.addEventListener('change',()=>{paused=reduce.matches;playback()});
function theme(dark){
  root.dataset.theme=dark?'dark':'light';mode.setAttribute('aria-pressed',dark);
  request();
}
mode.onclick=()=>{theme(root.dataset.theme!=='dark');try{localStorage.setItem('portfolio-theme',root.dataset.theme)}catch{}};
theme(root.dataset.theme==='dark');
function inspect(hit){
  if(!hit)return;
  part=hit.part;
  if(part<0||part>=72||hit.id>=1440*720||!hover){part=-1;return}
  const v=hit.id,meters=grid[2*v]-128;
  const z=Math.round(meters*Math.abs(meters)/1.6384);
  const lat=89.875-Math.floor(v/1440)*.25,lon=(v%1440)*.25-179.875;
  const pos=Math.abs(lat).toFixed(1)+'°'+(lat<0?'S':'N')+'  '+Math.abs(lon).toFixed(1)+'°'+(lon<0?'W':'E');
  if(p>=1.91){
    const id=Math.floor((v%1440)/12)+120*(59-Math.floor(v/1440/12));
    selected=byCell.has(id)?id:-1;
    if(selected>=0){reportCell();return}
    sample.textContent=pos+' · No samples';
    return
  }
  sample.textContent=(w>540&&(w<900||w>1080)?pos+'　':'')+(classes[grid[2*v+1]]||'No data')+' · ≈ '+z.toLocaleString('en-US')+' m';
}
function tick(now){
  raf=0;
  const dynamic=Math.abs(travel-travelTarget)>.0001||Math.abs(generation-progress)>.001||!!hold||!!drag||dirty||Math.abs(target-p)>.001||Math.abs(previewGoal-preview)>.005;
  if(last&&now-last<(dynamic?14:38)){request();return}
  let dt=last?Math.min(.12,(now-last)*.001):.032;
  if(last&&dt>.084&&now-last<250&&quality>.66&&++low>9){quality*=.8;low=0;measure()}
  last=now;
  if(!paused&&p<1.91)time+=dt;
  const follow=reduce.matches?1:1-Math.exp(-dt*11);
  travel+=(travelTarget-travel)*follow;
  if(Math.abs(travel-travelTarget)<.0001)travel=travelTarget;
  progress+=(generation-progress)*follow;
  if(Math.abs(progress-generation)<.001)progress=generation;
  p+=(target-p)*follow;
  if(Math.abs(p-target)<.001)p=target;
  const step=Math.round(p);
  if(hold){
    curl=reduce.matches?Number(hold.active):clamp(curl+dt*(hold.active?1.48:-1.95));
    if(!curl&&!hold.active)hold=null
  }
  const fold=ramp(p,1.035,1.91)*(1-ease(curl));
  const bend=1-fold;
  const inspectable=p<=.055||p>=1.91;
  const us=ramp(p,.42,.88)*(1-ramp(p,1.035,1.40));
  const sites=us===1?ramp(p,.88,.96)*(1-ramp(p,1,1.035))*(1-ramp(travel,.03,.28)):0;
  sitesActive=sites>.3;
  const focusing=inspectable&&hover&&part>=0&&!drag&&!hold;
  lens+=(Number(focusing)-lens)*follow;
  preview+=(previewGoal-preview)*follow;
  // Open the surface once, just ahead of the scan. Both reading
  // positions and the reverse journey resolve to a continuous Earth.
  const puzzle=reduce.matches?0:ramp(p,.055,.285)*(1-ramp(p,.30,.71));
  const initial=1-ramp(p,.1,.9);
  const cover=ramp(p,1.26,1.87);
  const scan=p<1?-.12+1.24*ramp(p,.22,.84):-.12+1.24*ramp(p,1.31,1.85);
  // Preserve the apparent radius as the two hemispheres roll onto a plane.
  const half=bend<.001?Math.PI:Math.sin(Math.min(Math.PI/2,bend*Math.PI))/bend;
  const small=mobile.matches;
  const sky=1-ramp(p,0,.88);
  const horizon=horizonY-Math.min(scrollY,h)*.38;
  const startR=small?Math.max(w*.62,(footY-horizonY)*.78):Math.max(w*.63,h*.81);
  const reliefR=hold?Math.min(w*.37,Math.max(100,(worldBottom-worldTop)*.46)):small?Math.min(w*.64,reliefY*.69):Math.min(w*.474,h*.79);
  const available=Math.min(h*.72,worldBottom-worldTop-(small?16:34));
  mapY=(worldTop+worldBottom)/2;
  const mapR=Math.min(w*(small?.493:.47),available*1.14);
  const usR=small?Math.min(w*1.05,reliefY*1.52):Math.min(w*.557,h*1.24);
  const endR=lerp(lerp(reliefR,usR,us),mapR/1.14,fold)/half;
  let scale=lerp(endR,startR,sky);
  let cx=w*lerp((small||hold) ? .5 : lerp(.175,.244,us),.5,sky+(1-sky)*fold);
  let cy=lerp(lerp(hold?mapY:small?reliefY*.50:h*.46,mapY,fold),horizon+startR,sky);
  const closeup=localView(small,scale,cx,cy);
  if(closeup&&!reduce.matches&&closeup.amt>0){
    // Retarget the globe itself before the high-resolution mesh takes over.
    scale=Math.min(scale*65,closeup.scale*6371000);
    cx=closeup.x-closeup.dx*scale;
    cy=closeup.y-closeup.dy*scale
  }
  originX=cx;originY=cy;radius=scale;
  frameScene();
  const spin=free?0:Math.sin(time*.108)*.048;
  const meridian=pan+spin-Math.round(pan+spin);
  const goal=usLongitude/360,delta=goal-meridian;
  // Take the shorter route to North America, even after manual rotation.
  const azimuth=p<1?meridian+(delta-Math.round(delta))*us:lerp(goal,0,1-us);
  const offset=(hold?hold.pan:azimuth)*(1-fold);
  const inclination=lerp(pitch-sky*.94,usLatitude*degree,us);
  if(p>=1.91&&!hold)mapWidth=scale*2.28*Math.PI;
  canvas.classList.toggle('world',p>=1.91);
  canvas.classList.toggle('outside',hover&&!drag&&!hitArea(x,y));
  if(!hold&&hover&&!drag&&(!inspectable||!hitArea(x,y))){dirty=false;part=-1}
  const picking=inspectable&&!hold&&hover&&!drag&&hitArea(x,y)&&(dirty||(!paused&&p<1.90&&now-pickAt>220))&&now-pickAt>54;
  // The map stays fixed while the measurements change. Reuse that frame.
  const locked=us===1&&p>=.90&&!hold&&lens<.001;
  const stable=(locked||p>=1.91)&&!hold&&Math.abs(preview)<.001;
  const base=closeup&&closeup.opacity===1?[root.dataset.theme,field.id,travel.toFixed(5),closeup.split].join('/'):stable&&!closeup?root.dataset.theme+(locked?'US':'world'):'';
  let hit;
  if(!base||stillKey!==base)hit=draw({field:closeup,w,h,res,cx,cy,horizon,sky,foot:footY-scrollY,bend,us,pan:offset,pitch:hold?hold.tilt:inclination,marker:ramp(curl,.85,1),scale,night:initial,cover,gap:puzzle,time,x,y,over:lens,part,scan,dark:Number(root.dataset.theme==='dark'),step,focus:preview,pick:picking&&p<1.91});
  stillKey=base;
  if(picking){inspect(p>=1.91?mapCell(x,y):hit);pickAt=now;dirty=false}
  if(!hover||drag)dirty=false;
  if(!hover||part<0||p<1.91)selected=-1;
  if(sites>0)drawSites(sites);
  else {
    sitePaint='';
    if(step===2||!driftCanvas.hidden)showExperiment(p>=1.91&&!hold)
  }
  const viewing=!!hold||(hover&&part>=0&&!drag);
  sample.hidden=!viewing;caption.hidden=viewing;
  const words=step===0?'Drag to rotate · Scroll to reveal terrain':(mobile.matches?'Tap a site to compare regions':'Point at a site to compare regions');
  if(caption.textContent!==words)caption.textContent=words;
  if(hold?.active&&curl===1&&lens<.01){last=0;return}
  if((!paused&&!locked&&p<1.90)||dynamic||Math.abs(lens-Number(focusing))>.01||dirty||viewing!==focusing)request();else last=0;
}
function hitArea(px,py){
  if(p>=1.91)return mapCell(px,py).part>=0;
  if(p>1.08)return true;
  if(p<.45&&py>footY-scrollY)return false;
  return Math.hypot(px-originX,py-originY)<radius*1.055
}
function pointer(e){
  const r=canvas.getBoundingClientRect();
  x=e.clientX-r.left;y=e.clientY-r.top;hover=true;dirty=true;request()
}
canvas.addEventListener('pointerdown',e=>{
  if(e.button!==0)return;
  pointer(e);
  if(!hitArea(x,y)||travel>.25&&travel<4.1)return;
  if(sitesActive){chosen=nearestSite();followRegion(chosen);displayRegion(chosen);request();return}
  drag={id:e.pointerId,x,y,pan:pan+(free?0:Math.sin(time*.108)*.048),pitch};dragged=false;
  canvas.setPointerCapture(e.pointerId);
  foldHere(x,y);
});
canvas.addEventListener('pointermove',e=>{
  pointer(e);
  if(!drag||drag.id!==e.pointerId)return;
  const dx=x-drag.x,dy=y-drag.y;
  if(Math.hypot(dx,dy)>5)dragged=true;
  if(dragged&&hold)unfold();
  if(dragged&&p<.55){free=1;pan=drag.pan-dx/w*.56;pitch=Math.max(-1.15,Math.min(1.15,drag.pitch+dy/h*2.2))}
});
function leave(){unfold();hover=false;part=-1;drag=null;request()}
canvas.addEventListener('pointerup',e=>{
  unfold();drag=null;pointer(e);
  if(e.pointerType!=='mouse'&&dragged)leave()
});
canvas.addEventListener('pointercancel',leave);
window.addEventListener('blur',leave);
canvas.addEventListener('pointerleave',e=>{if(!drag&&e.pointerType==='mouse')leave()});
canvas.addEventListener('contextmenu',e=>{if(hold)e.preventDefault()});
canvas.addEventListener('keyup',e=>{if(e.key===' ')unfold()});
canvas.addEventListener('keydown',e=>{
  if(sitesActive&&e.key.startsWith('Arrow')){
    chosen=(chosen+(e.key==='ArrowLeft'||e.key==='ArrowUp'?8:1))%9;
    hover=false;followRegion(chosen);displayRegion(chosen);request();e.preventDefault();return
  }
  if(e.key===' '&&p>=1.91){
    e.preventDefault();
    if(!e.repeat){if(!hover||part<0){x=w/2;y=mapY;hover=true}foldHere(x,y)}
    return
  }
  if(e.key==='Enter'||e.key===' '){if(e.repeat)return;previewGoal=previewGoal?0:1;request()}
  else if(e.key.startsWith('Arrow')){
    free=1;
    if(p>1.5){hover=true;x=Math.max(0,Math.min(w,(x<0?w/2:x)+(e.key==='ArrowRight'?25:e.key==='ArrowLeft'?-25:0)));y=Math.max(0,Math.min(h,(y<0?mapY:y)+(e.key==='ArrowDown'?25:e.key==='ArrowUp'?-25:0)));dirty=true}
    else {pan+=(e.key==='ArrowRight'?.05:e.key==='ArrowLeft'?-.05:0);pitch=Math.max(-1.15,Math.min(1.15,pitch+(e.key==='ArrowUp'?.12:e.key==='ArrowDown'?-.12:0)))}
    request()
  }else return;
  e.preventDefault();
});
canvas.addEventListener('blur',()=>{previewGoal=0;leave()});
for(const link of document.querySelectorAll('.intro a')){
  const show=()=>{previewGoal=link.hash==='#papers'?1:-1;request()};
  const hide=()=>{previewGoal=0;request()};
  link.addEventListener('pointerenter',show);link.addEventListener('pointerleave',hide);
  link.addEventListener('focus',show);link.addEventListener('blur',hide);link.addEventListener('click',hide)
}
window.addEventListener('scroll',movePage,{passive:true});
document.addEventListener('visibilitychange',()=>{last=0;request()});
const observer=new ResizeObserver(measure);
[canvas,...sections,cases,nameplate,bio,worldTitle,worldText,terrainText].forEach(el=>observer.observe(el));
new IntersectionObserver(([e])=>{visible=e.isIntersecting;last=0;if(visible)request();else{cancelAnimationFrame(raf);raf=0}}).observe(canvas);
async function init(){
  try {
    grid=await readGlobe();
    draw=makeAtlas(canvas,grid);
    if(!draw)throw Error('WebGL unavailable');
    root.classList.add('tracked');measure();playback()
  }catch(e){
    root.classList.remove('tracked');console.warn('Static map',e);
    canvas.closest('figure').classList.add('fallback');
    caption.textContent='Global land cover · MODIS 2024';btn.hidden=true;
    if(!grid){canvas.closest('figure').style.display='none';return}
    const preview=document.createElement('canvas');preview.width=1440;preview.height=720;
    const ctx=preview.getContext('2d'),img=ctx.createImageData(1440,720);
    for(let i=0;i<1440*720;i++){
      const v=grid[2*i+1];
      img.data.set(v===255?[154,154,154,255]:v===17?[15,38,69,255]:v===15?[189,210,226,255]:v<6?[35,145,142,255]:[221,155,88,255],4*i)
    }
    ctx.putImageData(img,0,0);
    preview.style.cssText='width:94%;margin:auto;display:block;position:relative;top:50%;transform:translateY(-50%)';preview.setAttribute('aria-label','MODIS land cover, 2024');canvas.replaceWith(preview)
  }
}
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();draw=null;cancelAnimationFrame(raf);raf=0});
canvas.addEventListener('webglcontextrestored',init);
init();
const statusText=document.querySelector('#copy-status');
let timeout;
document.querySelector('#copy').onclick=async()=>{
  const address=document.querySelector('#addr');
  try {await navigator.clipboard.writeText(address.textContent);statusText.textContent='Copied'}
  catch {const range=document.createRange();range.selectNodeContents(address);getSelection().removeAllRanges();getSelection().addRange(range);statusText.textContent='Email selected'}
  clearTimeout(timeout);timeout=setTimeout(()=>{statusText.textContent=''},2000)
};
