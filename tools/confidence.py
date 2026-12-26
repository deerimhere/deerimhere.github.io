"""Build the interactive confidence layer with python tools/confidence.py [archive.zip].
Requires pandas, numpy and pyarrow. Run from the site root.
Hwang, Jeong & Song (2026), https://doi.org/10.5281/zenodo.20233021
CC BY 4.0 https://creativecommons.org/licenses/by/4.0/
Adapted from the v1.1.0 tables by support weighting, averaging and rounding.
"""
import base64
import io
import json
from pathlib import Path
import sys
from urllib.request import urlopen
import zipfile
import numpy as np
import pandas as pd

url = ("https://zenodo.org/api/records/20233021/files/"
       "hunsoosong/recursive-land-cover-classification-v1.1.0.zip/content")
archive = zipfile.ZipFile(sys.argv[1] if len(sys.argv)>1 else io.BytesIO(urlopen(url).read()))

def table(name):
    path = next(p for p in archive.namelist() if p.endswith('/results/'+name))
    stream = io.BytesIO(archive.read(path))
    df = pd.read_parquet(stream) if name.endswith('parquet') else pd.read_csv(stream)
    return df[df.arm == 'D'].copy()

grid = table('grid_per_class_acc.parquet')
# Check geographic indexing against every observed class centroid.
assert ((grid.cell_lon + 180)//3 == grid.cell_id%120).all()
assert ((grid.cell_lat + 90)//3 == grid.cell_id//120).all()
grid['scores'] = grid.n * grid.mean_conf
grid['hits'] = grid.n * grid.acc
cells = grid.groupby(['cell_id','generation'])[['n','scores','hits']].sum()
support = cells.n.unstack()
assert support.shape == (2204,10) and support.nunique(axis=1).eq(1).all()
assert (support.sum()==300000).all()
confidence = (cells.scores/cells.n).unstack()
assert confidence.notna().all().all() and confidence.min().min()>=0 and confidence.max().max()<=1
metrics = table('metrics_long.csv')
assert metrics.groupby('gen').sampling_seed.nunique().eq(3).all()
stats = metrics.groupby('gen')[['accuracy','ece_scaled']].mean()
assert np.allclose(cells.hits.unstack().sum()/support.sum(),stats.accuracy)
# Each row is one 3-degree test cell. Scores have a 0.01 percentage point resolution.
data = np.column_stack([confidence.index,np.rint(confidence.to_numpy()*10000)]).astype('<u2')
packed = base64.b64encode(data.tobytes()).decode('ascii')
out = '// Hwang, Jeong & Song (2026) · CC BY 4.0 · doi:10.5281/zenodo.20233021 · tools/confidence.py\n'
out += 'const experiment='+json.dumps((stats*100).round(6).values.tolist())+';\n'
out += "const cellSeries='"+packed+"';\n"
Path('art/confidence.js').write_text(out,encoding='utf-8')
print(stats, len(packed))
