"""Compress the London BODS GTFS into shared stopping patterns and trip start times."""
from collections import defaultdict, Counter
import csv
import io
import json
from pathlib import Path
import zipfile
from urllib.request import urlretrieve

archive = Path('london.zip')
if not archive.is_file():
    urlretrieve('https://data.bus-data.dft.gov.uk/timetable/download/gtfs-file/london/',archive)
feed = zipfile.ZipFile(archive)
network = json.loads(Path('public/network.json').read_text())
names = [line['name'] for line in network['lines']]

def rows(name):
    return csv.DictReader(io.TextIOWrapper(feed.open(name+'.txt'), encoding='utf8'))

routes = {r['route_id']:names.index(r['route_short_name']) for r in rows('routes')
          if r['route_type']=='1' and r['route_short_name'] in names}
parents = {r['stop_id']:r['parent_station'] or r['stop_id'] for r in rows('stops')}
trips = {r['trip_id'].encode():(routes[r['route_id']],r['service_id']) for r in rows('trips')
         if r['route_id'] in routes}
used = set(day for _,day in trips.values())
calendar = {r['service_id']:[r['start_date'],r['end_date'],''.join(list(r.values())[1:8]),{}]
            for r in rows('calendar') if r['service_id'] in used}
for r in rows('calendar_dates'):
    if r['service_id'] in used:
        calendar.setdefault(r['service_id'],['','', '0000000',{}])[3][r['date']]=int(r['exception_type']=='1')

def seconds(time):
    h,m,s=map(int,time.split(b':'))
    return h*3600+m*60+s

calls=defaultdict(list)
unknown=Counter()
with feed.open('stop_times.txt') as stream:
    for row in stream:
        if b',940' not in row:
            continue
        trip,arr,dep,stop,seq,_=row.split(b',',5)
        if trip not in trips:
            continue
        sid=parents[stop.decode()]
        if sid in ('9400ZZNEUGST','9400ZZBPSUST'):
            sid=sid.replace('9400','940G')
        if sid not in network['stations']:
            unknown[sid]+=1
            continue
        calls[trip].append((int(seq),sid,seconds(arr),seconds(dep)))
patterns={}
services=defaultdict(list)
for trip,stops in calls.items():
    stops.sort()
    if len(stops)<2:
        continue
    line,day=trips[trip]
    start=stops[0][2]
    pattern=tuple((sid,arr-start,dep-start) for _,sid,arr,dep in stops)
    index=patterns.setdefault(pattern,len(patterns))
    services[day].append([line,index,start])
print('Trips',len(trips),'mapped',len(calls),'patterns',len(patterns),'unmapped',unknown.most_common(20))
print('Calendars',len(calendar),Counter(i for i,d in trips.values()))
data=dict(info=next(rows('feed_info')),patterns=list(patterns),services=services,calendar=calendar)
Path('public/timetable.json').write_text(json.dumps(data,separators=(',',':')))
