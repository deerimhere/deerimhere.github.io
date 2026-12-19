'use strict';

// mountain.js draws the live scene. tools/terrain.js generates the static fallback.
const root = document.documentElement;

const toggle = document.querySelector('#theme');
const dark = () => root.dataset.theme === 'dark';
const stage=document.querySelector('.stage');
const canvas=document.querySelector('#landscape');
const motion=document.querySelector('#motion');
let fallbackImages;
const paperOne=document.querySelector('#papers');
const paperTwo=document.querySelector('#land-cover');
const mobile=matchMedia('(max-width:900px)');
const textBlocks=[...document.querySelectorAll('.bio,.paper-text')];
let width,ht,first,second,chapter=0,scrollRatio=0,bioEnd=0;
const bound=v=>Math.min(1,Math.max(0,v));
const reduce=matchMedia('(prefers-reduced-motion: reduce)');
let frame,visible=false,paused=reduce.matches,handle=0,stamp=0;
let time=paused?4:0;
let dirty=false,active=false,idle=0;
const opacities=[];
const curve=t=>t*t*(3-2*t);
const playing=()=>visible && !document.hidden && frame;
const ramp=(position,start,end)=>curve(bound((position-start)/(end-start)));

// Each layer follows the scroll position directly. Scrolling back retraces the
// same path, including the short overhead view between the papers.
function layers(position){
  const map=ramp(position,1.02,1.39)-ramp(position,1.49,1.85);
  // Sweep the forest in world coordinates, then move past the edge of the mesh.
  const t=bound(position);
  const scan=.76-1.38*t-(mobile.matches?.92:.50)*t*(1-t)-1.28*ramp(t,.70,1);
  // The second paper brings the whole point cloud back after the map view.
  const cloud=ramp(position,1.5,1.96);
  const crowns=ramp(position,1.69,1.98);
  return {map,cloud,crowns,scan};
}
function playback(){
  const label=paused?'Play animation':'Pause animation';
  motion.title=label;
  motion.setAttribute('aria-label',label);
  motion.classList.toggle('paused',paused);
}
function size(){
  width=stage.clientWidth;
  ht=stage.clientHeight;
  const y=scrollY;
  bioEnd=textBlocks[0].getBoundingClientRect().bottom+y;
  const anchor=el=>el.getBoundingClientRect().top+y-parseFloat(getComputedStyle(el).scrollMarginTop);
  first=anchor(paperOne);
  second=anchor(paperTwo);
  // Keep the drawing buffer stable throughout a scroll.
  const ratio=Math.min(devicePixelRatio,1.65,Math.sqrt(1400000/(width*ht)));
  const w=Math.round(width*ratio),h=Math.round(ht*ratio);
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
}
function scrollScene(){
  if(!first)return;
  const y=scrollY,previous=reduce.matches?chapter:scrollRatio;
  scrollRatio=y<first?bound(y/first):1+bound((y-first)/(second-first));
  chapter=Math.round(scrollRatio);
  // Keep fragments of the previous paper out of the next scene.
  textBlocks.forEach((block,index)=>{
    const distance=Math.abs(scrollRatio-index);
    const opacity=mobile.matches?1:1-curve(bound((distance-.54)/.36));
    if(opacities[index]!==opacity){
      opacities[index]=opacity;
      block.style.opacity=opacity;
    }
  });
  if(previous===(reduce.matches?chapter:scrollRatio))return;
  if(fallbackImages)updateFallback();
  refresh();
}
window.addEventListener('scroll',scrollScene,{passive:true});
textBlocks.forEach((block,i)=>block.addEventListener('focusin',()=>{
  if(Math.abs(i-scrollRatio)>.55)window.scrollTo({top:[0,first,second][i],behavior:'instant'});
}));
function render(dt){
  if(!paused)time+=dt;
  const position=reduce.matches?chapter:scrollRatio;
  const {map,cloud,crowns,scan}=layers(position);
  const p=curve(bound(position)),q=curve(bound(position-1));
  const zoom=1+1.26*p+2.04*q;
  const angle=.075*Math.sin(time*.33)-.16*p+.34*q;
  const growth=curve(Math.min(1,time/1.8));
  // Keep the scan in the gap between the biography and paper on narrow screens.
  const lift=mobile.matches?.37*ramp(position,0,.48)*(1-ramp(position,.48,.94)):0;
  frame.draw(angle,map,cloud,scan,growth,dark(),zoom,p,q,mobile.matches,ht,crowns,bioEnd,lift);
}
function schedule(){
  if(!handle&&playing())handle=requestAnimationFrame(tick);
}
function tick(now){
  handle=0;
  if(!playing()||(!dirty&&paused))return;
  const elapsed=now-stamp;
  if((stamp&&elapsed<1000/60-1)||!frame.ready()){
    schedule();
    return;
  }
  render(stamp?Math.min(.07,elapsed*.001):0);
  stamp=now;
  dirty=false;
  // The slow camera drift needs fewer frames. Scroll wakes it immediately.
  if(!paused)idle=setTimeout(schedule,32);
}
function refresh(){
  dirty=true;
  clearTimeout(idle);
  if(playing())schedule();
  else{
    cancelAnimationFrame(handle);
    handle=stamp=0;
  }
}
function pause(value){
  paused=value;
  if(paused && reduce.matches)time=Math.max(time,4);
  playback();
  if(fallbackImages)updateFallback();
  refresh();
}
motion.onclick=()=>pause(!paused);
reduce.addEventListener('change',()=>pause(reduce.matches));
function updateFallback(){
  const position=reduce.matches?chapter:scrollRatio;
  const {map,cloud:revisit}=layers(position);
  const cloud=1-ramp(position,.16,.84)+revisit;
  const weights=[cloud,(1-cloud)*(1-map),(1-cloud)*map];
  fallbackImages.forEach((image,i)=>{
    if(weights[i]>0){
      const src='art/'+image.dataset.projection+'-'+root.dataset.theme+'.webp';
      if(image.getAttribute('src')!==src)image.src=src;
    }
    image.style.opacity=weights[i];
  });
}
function fallback(){
  frame=null;
  refresh();
  stage.classList.add('static');
  if(!fallbackImages){
    fallbackImages=['points','relief','contours'].map(projection=>{
      const image=new Image();
      image.dataset.projection=projection;
      image.alt='';
      stage.append(image);
      return image;
    });
    stage.setAttribute('role','img');
    stage.setAttribute('aria-label',canvas.getAttribute('aria-label'));
  }
  updateFallback();
}
function initialize(){
  try{
    frame=makeMountain(canvas);
    if(fallbackImages){
      fallbackImages.forEach(image=>image.remove());
      fallbackImages=null;
      stage.removeAttribute('role');
      stage.removeAttribute('aria-label');
    }
    stage.classList.remove('static');
    if(!first)size();
    scrollScene();playback();
    refresh();
  }catch(error){
    console.warn('Using static terrain',error);
    fallback();
  }
}
canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();fallback()});
canvas.addEventListener('webglcontextrestored',initialize);
document.addEventListener('visibilitychange',refresh);
const sizing=new ResizeObserver(()=>{size();scrollScene();refresh()});
sizing.observe(stage);
sizing.observe(paperOne);
sizing.observe(paperTwo);
textBlocks.forEach(block=>sizing.observe(block));
new IntersectionObserver(([entry])=>{
  visible=entry.intersectionRatio>.14;
  if(visible&&!active){active=true;initialize()}
  else refresh();
},{threshold:[0,.15]}).observe(stage);
function setTheme(name){
  root.dataset.theme=name;
  toggle.setAttribute('aria-pressed',dark());
  if(fallbackImages)updateFallback();
  refresh();
}
setTheme(root.dataset.theme);
toggle.onclick=()=>{
  setTheme(dark()?'light':'dark');
  try {localStorage.setItem('portfolio-theme',root.dataset.theme)} catch {}
};

const statusText=document.querySelector('#copy-status');
let timeout;
document.querySelector('#copy').onclick=async()=>{
  const address=document.querySelector('#addr');
  try {
    await navigator.clipboard.writeText(address.textContent);
    statusText.textContent='Copied';
  } catch {
    const range=document.createRange();
    range.selectNodeContents(address);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    statusText.textContent='Email selected';
  }
  clearTimeout(timeout);
  timeout=setTimeout(()=>{statusText.textContent=''},2000);
};
