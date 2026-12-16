"""Sample 30 m NASA SRTM elevation tiles across the Underground map extent."""
from datetime import date
from pathlib import Path
from urllib.request import urlopen
import gzip
import json
import struct

OUT = Path('public/terrain.json')
SPACING = 250
MIN_X, MAX_X, MIN_Z, MAX_Z = -35000, 27500, -22500, 12500

def tile(name):
    url = f'https://elevation-tiles-prod.s3.amazonaws.com/skadi/N51/{name}.hgt.gz'
    compressed = urlopen(url, timeout=90).read()
    raw = gzip.decompress(compressed)
    return struct.unpack('>' + str(len(raw) // 2) + 'h', raw)

tiles = {name: tile(name) for name in ('N51W001', 'N51E000')}

def elevation(x, z):
    lon, lat = x / 69428 - .125, 51.51 - z / 111260
    data = tiles['N51W001' if lon < 0 else 'N51E000']
    col = round((lon + 1 if lon < 0 else lon) * 3600)
    row = round((52 - lat) * 3600)
    value = data[max(0, min(3600, row)) * 3601 + max(0, min(3600, col))]
    if value == -32768:
        raise ValueError(f'SRTM void at {lat}, {lon}')
    return value

columns = (MAX_X - MIN_X) // SPACING + 1
rows = (MAX_Z - MIN_Z) // SPACING + 1
heights = [elevation(MIN_X + col * SPACING, MIN_Z + row * SPACING)
           for row in range(rows) for col in range(columns)]
data = {
    'source': 'NASA SRTM 1 arc-second elevation data via AWS Terrain Tiles',
    'sourceUrl': 'https://elevation-tiles-prod.s3.amazonaws.com/skadi/N51/',
    'attribution': 'NASA / USGS SRTM; distributed by AWS Terrain Tiles',
    'retrieved': date.today().isoformat(), 'resolutionM': 30, 'verticalDatum': 'EGM96',
    'minX': MIN_X, 'minZ': MIN_Z, 'spacingM': SPACING,
    'columns': columns, 'rows': rows, 'elevations': heights,
}
OUT.write_text(json.dumps(data, separators=(',', ':')))
print(f'Wrote {columns}×{rows} elevation samples to {OUT}')
