"""Run python tools/sites.py path/to/regions_config.py to rebuild art/sites.js.
Source: https://github.com/hunsoosong/alphaearth-terrain-refinement/blob/main/data/regions_config.py
See art/sites-license.txt. The input is parsed without executing it.
Table 4 values are transcribed from Hwang & Song, doi:10.1016/j.isprsjprs.2026.11.051.
"""
import sys
from pathlib import Path
import ast,json,collections
defs=ast.parse(Path(sys.argv[1]).read_text(encoding="utf-8-sig")).body
reg={i.target.id:ast.literal_eval(i.value) for i in defs if isinstance(i,ast.AnnAssign)}
print(len(reg['REGIONS']),collections.Counter(reg['AOI_ECOREGION9'].values()))
rows=[
 ['Coastal Plains',4595,6.27,2.88,2.37],
 ['Northern Appalachians',792,8.63,3.17,3.42],
 ['Southern Appalachians',900,8.87,4.62,3.50],
 ['Southern Plains',4688,1.38,1.29,.95],
 ['Temperate Plains',1040,3.24,1.56,1.18],
 ['Upper Midwest',1648,7.19,3.28,2.43],
 ['Western Mountains',2329,6.98,5.48,4.63],
 ['Xeric',3266,3.08,2.84,2.38]]
groups=[row[0] for row in rows]
pts=[]
for name,(l,s,r,n) in reg['REGIONS'].items():
 pts.append([round((l+r)/2,5),round((s+n)/2,5),groups.index(reg['AOI_ECOREGION9'][name])])
assert len(pts)==113 and set(reg['REGIONS'])==set(reg['AOI_ECOREGION9'])
assert sum(row[1] for row in rows)==19258
assert all(-125 <= x <= -66 and 24 <= y <= 50 for x,y,_ in pts)
print([sum(p[i] for p in rows)/8 for i in [2,3,4]])
rows.append(['8-region mean',sum(row[1] for row in rows),5.70,3.14,2.61])
(Path(__file__).resolve().parents[1] / 'art/sites.js').write_text("""// Hwang & Song (2027), Tables 2–4, doi:10.1016/j.isprsjprs.2026.11.051
// Ecoregion, held-out patches, RMSE in metres (GLO-30, S1+S2, AlphaEarth).
const regions="""+json.dumps(rows,ensure_ascii=False).replace('], [','],\n  [')+""";
// Study-area centroids (longitude, latitude, ecoregion index) from
// github.com/hunsoosong/alphaearth-terrain-refinement/blob/main/data/regions_config.py
const studySites="""+json.dumps(pts).replace('], [','],\n  [')+';\n',encoding='utf-8')
