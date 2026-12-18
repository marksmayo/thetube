"""Extract OSM switch nodes that connect mapped London Underground track ways."""
from datetime import date
from pathlib import Path
from urllib.request import Request, urlopen
from collections import defaultdict
import json
import math
import re

OUT = Path('public/track-junctions.json')
BOUNDS = '51.3,-0.7,51.8,0.4'
ENDPOINTS = (
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass.nchc.org.tw/api/interpreter',
)
CELL = 30
MAX_SNAP_M = 15


def overpass(query):
    error = None
    for endpoint in ENDPOINTS:
        try:
            request = Request(endpoint, data=query.encode(), headers={
                'User-Agent': 'TubeAtlas/1.0 (public track geometry viewer)',
                'Content-Type': 'application/x-www-form-urlencoded',
            })
            with urlopen(request, timeout=120) as response:
                return json.loads(response.read())
        except Exception as caught:
            error = caught
    raise RuntimeError(f'Overpass query failed: {error}')


def xy(lon, lat):
    return [(lon + .125) * 69428, (51.51 - lat) * 111260]


def segment_projection(point, a, b):
    dx, dz = b[0] - a[0], b[1] - a[1]
    length2 = dx * dx + dz * dz
    t = max(0, min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / (length2 or 1)))
    projected = [a[0] + dx * t, a[1] + dz * t]
    return math.dist(point, projected), t, projected


def track_index(network):
    buckets = defaultdict(list)
    for line_index, line in enumerate(network['lines']):
        for from_id, to_id, points in line['segments']:
            if len(points) < 2:
                continue
            lengths = [math.dist(a, b) for a, b in zip(points, points[1:])]
            total = sum(lengths)
            travelled = 0
            for index, (a, b) in enumerate(zip(points, points[1:])):
                segment = (line_index, from_id, to_id, a, b, travelled, lengths[index], total)
                for ix in range(math.floor(min(a[0], b[0]) / CELL), math.floor(max(a[0], b[0]) / CELL) + 1):
                    for iz in range(math.floor(min(a[1], b[1]) / CELL), math.floor(max(a[1], b[1]) / CELL) + 1):
                        buckets[ix, iz].append(segment)
                travelled += lengths[index]
    return buckets


def nearest_track(point, buckets):
    matches = {}
    for ix in range(math.floor((point[0] - MAX_SNAP_M) / CELL), math.floor((point[0] + MAX_SNAP_M) / CELL) + 1):
        for iz in range(math.floor((point[1] - MAX_SNAP_M) / CELL), math.floor((point[1] + MAX_SNAP_M) / CELL) + 1):
            for segment in buckets.get((ix, iz), ()):
                matches[id(segment)] = segment
    best = None
    for line_index, from_id, to_id, a, b, before, length, total in matches.values():
        distance, local, snapped = segment_projection(point, a, b)
        if best is None or distance < best['distanceM']:
            best = {
                'lineIndex': line_index,
                'from': from_id,
                'to': to_id,
                'progress': (before + local * length) / total,
                'snap': snapped,
                'distanceM': distance,
            }
    return best


def line_names(way):
    value = way.get('tags', {}).get('line', '')
    return {name.strip().casefold() for name in re.split(r'[;,]', value) if name.strip()}


def branch_endpoint(way, switch_id, direction, nodes):
    refs = way.get('nodes', [])
    for index, ref in enumerate(refs):
        if ref != switch_id:
            continue
        cursor = index
        distance = 0
        previous = nodes.get(switch_id)
        while 0 <= cursor + direction < len(refs) and distance < 15:
            cursor += direction
            current = nodes.get(refs[cursor])
            if not current or not previous:
                return None
            start, end = xy(previous['lon'], previous['lat']), xy(current['lon'], current['lat'])
            length = math.dist(start, end)
            if distance + length >= 15:
                fraction = (15 - distance) / length
                return [start[0] + (end[0] - start[0]) * fraction,
                        start[1] + (end[1] - start[1]) * fraction]
            distance += length
            previous = current
        if distance >= 8 and previous:
            return xy(previous['lon'], previous['lat'])
    return None


def extract(network, switch_data, geometry_data):
    switches = {item['id']: item for item in switch_data if item.get('tags', {}).get('railway') == 'switch'}
    elements = geometry_data.get('elements', [])
    nodes = {item['id']: item for item in elements if item['type'] == 'node'}
    ways = [item for item in elements if item['type'] == 'way']
    ways_by_node = defaultdict(list)
    for way in ways:
        tags = way.get('tags', {})
        if tags.get('operator:wikidata') != 'Q20075' and tags.get('network:wikidata') != 'Q20075':
            continue
        for ref in way.get('nodes', []):
            ways_by_node[ref].append(way)

    buckets = track_index(network)
    records = []
    for switch_id, switch in switches.items():
        position = xy(switch['lon'], switch['lat'])
        match = nearest_track(position, buckets)
        if not match or match['distanceM'] > MAX_SNAP_M:
            continue
        line = network['lines'][match['lineIndex']]
        name = line['name'].casefold()
        connected = [way for way in ways_by_node.get(switch_id, []) if name in line_names(way)]
        branches = []
        for way in connected:
            for direction in (-1, 1):
                endpoint = branch_endpoint(way, switch_id, direction, nodes)
                if endpoint and all(math.dist(endpoint, prior) > 3 for prior in branches):
                    branches.append(endpoint)
        if len(branches) < 3:
            continue
        tags = switch.get('tags', {})
        records.append({
            'id': str(switch_id),
            'lineId': line['id'],
            'lineIndex': match['lineIndex'],
            'from': match['from'],
            'to': match['to'],
            'progress': round(match['progress'], 5),
            'position': [round(value, 2) for value in position],
            'snapPosition': [round(value, 2) for value in match['snap']],
            'distanceM': round(match['distanceM'], 2),
            'branches': [[round(value, 2) for value in branch] for branch in branches],
            'switchType': tags.get('railway:switch', 'unspecified'),
            'layer': tags.get('layer'),
            'source': f'https://www.openstreetmap.org/node/{switch_id}',
        })
    records.sort(key=lambda item: (item['lineIndex'], item['from'], item['progress']))
    return {
        'source': 'OpenStreetMap railway=switch nodes and connected Underground track ways',
        'sourceUrl': 'https://www.openstreetmap.org/',
        'license': 'Open Database License (ODbL)',
        'attribution': '© OpenStreetMap contributors',
        'retrieved': date.today().isoformat(),
        'snapToleranceM': MAX_SNAP_M,
        'records': records,
    }


def main():
    network = json.loads(Path('public/network.json').read_text(encoding='utf-8'))
    switches = overpass(f'[out:json][timeout:60];node["railway"="switch"]({BOUNDS});out body;')['elements']
    buckets = track_index(network)
    candidates = []
    for switch in switches:
        match = nearest_track(xy(switch['lon'], switch['lat']), buckets)
        if match and match['distanceM'] <= MAX_SNAP_M:
            candidates.append(switch)
    ids = ','.join(str(item['id']) for item in candidates)
    geometry = overpass(
        f'[out:json][timeout:90];node(id:{ids});way(bn)["railway"~"^(rail|light_rail|subway|tram)$"];out body;>;out skel qt;'
    )
    output = extract(network, switches, geometry)
    OUT.write_text(json.dumps(output, separators=(',', ':'), ensure_ascii=False) + '\n', encoding='utf-8')
    print(f'Wrote {len(output["records"])} mapped Underground switches from {len(candidates)} nearby OSM switch nodes')


if __name__ == '__main__':
    main()
