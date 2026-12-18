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
const compact=matchMedia('(max-width: 640px)');
let frame,visible=false,paused=reduce.matches,handle=0,stamp=0;
let time=paused?4:0;
let lastScroll=0,slow=0,quality=1,active=false;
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
  bioEnd=textBlocks[0].getBoundingClientRect().bottom+scrollY;
  const anchor=el=>el.getBoundingClientRect().top+scrollY-parseFloat(getComputedStyle(el).scrollMarginTop);
  first=anchor(paperOne);
  second=anchor(paperTwo);
  const ratio=Math.min(devicePixelRatio,1.65,Math.sqrt(1800000/(width*ht)))*quality;
  const w=Math.round(width*ratio),h=Math.round(ht*ratio);
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
}
function scrollScene(){
  if(!first)return;
  lastScroll=performance.now();
  scrollRatio=scrollY<first?bound(scrollY/first):1+bound((scrollY-first)/(second-first));
  chapter=Math.round(scrollRatio);
  // Keep fragments of the previous paper out of the next scene.
  textBlocks.forEach((block,index)=>{
    const distance=Math.abs(scrollRatio-index);
    const opacity=mobile.matches?1:1-curve(bound((distance-.54)/.36));
    block.style.opacity=opacity;
  });
  if(fallbackImages)updateFallback();
  if(playing()&&paused)render(0);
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
  frame(angle,map,cloud,scan,growth,dark(),zoom,p,q,mobile.matches,ht,crowns,bioEnd,lift);
}
function tick(now){
  handle=0;
  if(!playing()||paused)return;
  const elapsed=now-stamp;
  const budget=now-lastScroll<180?1000/(compact.matches?30:60):1000/(compact.matches?24:30);
  if(elapsed>=budget-1){
    const dt=stamp?Math.min(.07,elapsed*.001):0;
    if(stamp && elapsed>budget*1.9 && elapsed<200)slow++;
    else slow=Math.max(0,slow-1);
    if(slow>12 && quality>.7){quality*=.8;slow=0;size()}
    stamp=now;
    render(dt);
  }
  handle=requestAnimationFrame(tick);
}
function refresh(){
  cancelAnimationFrame(handle);
  handle=stamp=0;
  if(!playing())return;
  size();
  render(0);
  if(!paused)handle=requestAnimationFrame(tick);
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
  cancelAnimationFrame(handle);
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
    size();scrollScene();playback();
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
