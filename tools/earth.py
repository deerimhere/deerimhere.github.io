"""Prepare a 15 arc minute globe. Run from the repository root with
python tools/earth.py. Requires pillow, numpy, h5py. Sources are listed in index.html.
"""
import numpy as np, h5py, urllib.request, xml.etree.ElementTree as ET
from PIL import Image
import gzip, base64, tempfile
from pathlib import Path


def pack(fetch):
    with h5py.File(fetch('gmt','https://oceania.generic-mapping-tools.org/server/earth/earth_relief/earth_relief_10m_p.grd')) as f:
        z=f['z'][:][::-1]*float(f['z'].attrs['scale_factor'][0])
    # Sample the gridded values at target cell centres.
    def pixels(n,inc):
        return (np.arange(n)+0.5)*inc
    def bounds(v):
        return np.floor(v).astype(int),v%1
    x,a=bounds(pixels(1440,1.5)-.5)
    y,b=bounds(pixels(720,1.5)-.5)
    z=z[:,x]*(1-a)+z[:,x+1]*a
    z=z[y]*(1-b[:,None])+z[y+1]*b[:,None]
    h=np.clip(np.rint(128+1.28*np.sign(z)*np.sqrt(abs(z))),0,255).astype('u1')
    root='https://gibs.earthdata.nasa.gov/'
    legend=ET.parse(fetch('colors',root+'colormaps/v1.3/MODIS_IGBP_Land_Cover_Type.xml'))
    lut={tuple(map(int,k.get('rgb').split(','))):int(k.get('sourceValue').split(',')[-1]) for k in legend.iter() if k.get('sourceValue')}
    labels=np.zeros((1536,2560),dtype='u1')
    for j in range(3):
        for i in range(5):
            url=root+f'wmts/epsg4326/best/MODIS_Combined_L3_IGBP_Land_Cover_Type_Annual/default/2024-01-01/500m/2/{j}/{i}.png'
            t=Image.open(fetch(str(j)+str(i),url))
            assert t.mode=='P'
            palette=np.array(t.getpalette()).reshape(-1,3)
            index=np.array([lut.get(tuple(v),0) for v in palette]+[0]*(256-len(palette)))
            labels[j*512:j*512+512,i*512:i*512+512]=index[np.asarray(t)]
    c=labels[pixels(720,16/9).astype(int)[:,None],pixels(1440,16/9).astype(int)]
    raw=h.tobytes()+c.tobytes()
    data=base64.b64encode(gzip.compress(raw,9,mtime=0)).decode()
    Path('art/globe.js').write_text("const globeData='"+data+"';\n",encoding='ascii')
    print(len(data),np.unique(c,return_counts=True))

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as temp:
        def get(name,url):
            path=Path(temp)/name
            urllib.request.urlretrieve(url,path)
            return path
        pack(get)
