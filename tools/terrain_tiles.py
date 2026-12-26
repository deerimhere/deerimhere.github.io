"""Build the 4-level relief textures from the site root with python tools/terrain_tiles.py.
Needs opencv-python, requests and numpy. Uses a local zoomtiles/ download cache.
Mapzen terrain data https://registry.opendata.aws/terrain-tiles/
3DEP, GMTED2010 and SRTM data courtesy of the U.S. Geological Survey.
Centres from Hwang and Song (2027), Figs. 7-9. Each quadrant is normalized
separately for display and should not be used to read off absolute heights.
"""
from pathlib import Path
import requests, math, cv2, numpy as np, concurrent.futures, time
centers={9:(35.9374,-86.0166),8:(40.4209,-90.3314),7:(33.7564,-116.9664)}
def tile(arg):
 z,x,y=arg
 path=Path('zoomtiles')/f'{z}-{x}-{y}.png'
 if not path.exists():
  for i in range(3):
   try:
    r=requests.get(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',timeout=12)
    r.raise_for_status()
    assert r.content[:4]==b'\x89PNG'
    path.write_bytes(r.content)
    break
   except Exception as e:
    if i==2: raise e
    time.sleep(.4)
 b,g,r=cv2.split(cv2.imread(str(path)).astype('float32'))
 return (z,x,y),r*256+g+b/256-32768
def coords(lat,lon,z):
 N=256*2**z
 return (lon+180)*N/360, (1-math.asinh(math.tan(math.radians(lat)))/math.pi)*.5*N,40075016.686/N*math.cos(math.radians(lat))
def fetch(id,z,dim):
 x,y,res=coords(*centers[id],z)
 l,t=int((x-dim/2)//256),int((y-dim/2)//256)
 r,b=int((x+dim/2)//256),int((y+dim/2)//256)
 with concurrent.futures.ThreadPoolExecutor(6) as ex:
  data=dict(ex.map(tile,[(z,i,j) for i in range(l,r+1) for j in range(t,b+1)]))
 a=np.block([[data[z,i,j] for i in range(l,r+1)] for j in range(t,b+1)])
 return a,x-l*256,y-t*256,res

if __name__=='__main__':
 Path('zoomtiles').mkdir(exist_ok=True)
 for i in centers:
  levels=[]
  for z,n in [(5,610),(8,610),(11,610),(14,1536)]:
   a,x,y,res=fetch(i,z,n)
   area=cv2.getRectSubPix(a,(n,n),(x-.5,y-.5))
   if z<=8: area=np.maximum(area,0)
   # trim dynamic range to express detail in each view, keeping a smooth transition
   lo,hi=np.percentile(area,[.5,99.6])
   if i==7 and z==14: lo,hi=423,650
   field=cv2.resize(area,(768,768),interpolation=cv2.INTER_AREA if n>768 else cv2.INTER_CUBIC)
   levels.append(np.uint8(np.clip((field-lo)*255/(hi-lo),0,255)))
   print(i,z,res*n,lo,hi,flush=True)
  grid=np.block([levels[:2],levels[2:]])
  cv2.imwrite(f'art/surface-{i}.webp',grid,[cv2.IMWRITE_WEBP_QUALITY,94])
