"""Build the map from TfL route sequences, platform data and OSM rail segments."""
from pathlib import Path
from html import unescape
import math
import json
import re
from urllib.request import urlopen

keys = 'bakerloo central circle district hammersmith-city jubilee metropolitan northern piccadilly victoria waterloo-city'.split()
out = Path('public')
out.mkdir(exist_ok=True)

def source(filename,url):
    path=Path(filename)
    if path.exists():
        return path.read_text(encoding='utf-8-sig')
    with urlopen(url,timeout=60) as response:
        return response.read().decode('utf-8-sig')

def key(name):
    name = name.lower().replace('and','&').replace('saint','st')
    return re.sub('[^a-z0-9]', '', re.sub(r'\(.*?\)', '', name))

def xy(lon,lat):
    return [round((lon+.125)*69428),round((51.51-lat)*111260)]

levels = {}
depths=source('depths.html','https://www.metroxray.com/london/stations/')
for row in re.findall('<tr>(.*?)</tr>',depths):
    cells = [unescape(re.sub('<.*?>','',td)) for td in re.findall('<td.*?>(.*?)</td>',row)]
    if len(cells)==5:
        name,line,depth,height,ground = cells
        levels[key(name),line] = [float(re.search(r'\d+(?:\.\d+)?',depth)[0])*(-1 if 'above' in depth else 1),int(height), '≈' in depth]

tracks = {}
geojson=source('lines.json','https://raw.githubusercontent.com/oobrien/vis/master/tubecreature/data/tfl_lines.json')
for feature in json.loads(geojson)['features']:
    points = [xy(*point[:2]) for point in feature['geometry']['coordinates']]
    for l in feature['properties']['lines']:
        a,b=l.get('start_sid'),l.get('end_sid')
        if a and b:
            tracks[l['name'],a,b]=points
            tracks[l['name'],b,a]=points[::-1]

stations = {}
lines = []
for i,slug in enumerate(keys):
    data = json.loads(source(slug+'.json',f'https://api.tfl.gov.uk/Line/{slug}/Route/Sequence/all'))
    line = data['lineName']
    routes = [r['naptanIds'] for r in data['orderedLineRoutes']]
    stops = {p['id']:p for seq in data['stopPointSequences'] for p in seq['stopPoint']}
    for station in stops.values():
        sid = station['id']
        name = station['name'].replace(' Underground Station','').replace(')-Underground',')').strip()
        st = stations.setdefault(sid,dict(name=name,zone=station.get('zone'),pos=xy(station['lon'],station['lat']),levels={}))
        level = levels.get((key(name),line))
        if not level and name=='Willesden Green':
            level = [*levels[key(name),'Jubilee'][:2],True]
        if not level and name.startswith('Paddington'):
            level = [*levels[key(name),'Circle'][:2],True]
        assert level, (name,line)
        st['levels'][i] = level
    segments = []
    seen=set()
    for route in routes:
        for a,b in zip(route,route[1:]):
            if (b,a) in seen or (a,b) in seen or a==b:
                continue
            seen.add((a,b))
            points = tracks.get((line,a,b),[])
            if points and math.dist(points[0],stations[a]['pos'])>math.dist(points[-1],stations[a]['pos']):
                points=points[::-1]
            if not points:
                print('path?',line,stations[a]['name'],stations[b]['name'])
            segments.append([a,b,points])
    lines.append(dict(name=line,id=slug,segments=segments))
    print(line,len(stops),len(segments))
print('Stations',len(stations))
(out/'network.json').write_text(json.dumps(dict(stations=stations,lines=lines),separators=(',',':')))
