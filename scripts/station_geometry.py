"""Download mapped London Underground indoor geometry from OpenStreetMap."""
import json
import re
import time
from pathlib import Path
from urllib.request import Request, urlopen

RELATIONS = [
    1561581, 5827314, 5873189, 7216724, 15698863,
    15702473, 15704112, 15710692, 15727977,
]


def fetch(relation_id):
    request = Request(
        f"https://api.openstreetmap.org/api/0.6/relation/{relation_id}/full.json",
        headers={"User-Agent": "TubeAtlas/1.0 (public station geometry viewer)"},
    )
    with urlopen(request, timeout=60) as response:
        return json.loads(response.read())


def local_xy(lon, lat, origin):
    # Keep the same local London projection used by public/network.json.
    x = (lon + .125) * 69428
    y = (51.51 - lat) * 111260
    return [round(x - origin[0], 2), round(y - origin[1], 2)]


def model(relation_id, network):
    data = fetch(relation_id)
    relations = {item["id"]: item for item in data["elements"] if item["type"] == "relation"}
    root = relations[relation_id]
    station_name = re.sub(r" Tube Station \(.*", "", root.get("tags", {}).get("name", ""))
    if station_name == "King's Cross":
        station_name = "King's Cross St. Pancras"
    normalized = re.sub(r"[^a-z0-9]", "", station_name.lower().replace("&", "and"))
    station = next(
        (item for item in network["stations"].values()
         if re.sub(r"[^a-z0-9]", "", item["name"].lower().replace("&", "and")) == normalized),
        None,
    )
    # Bank and Monument is a single mapped station model; attach it to Bank.
    if not station and station_name == "Bank and Monument":
        station = next((item for item in network["stations"].values() if item["name"] == "Bank"), None)
    if not station:
        return None

    elements = {(item["type"], item["id"]): item for item in data["elements"]}
    nodes = {item["id"]: item for item in data["elements"] if item["type"] == "node"}
    features = []
    for member in root.get("members", []):
        item = elements.get((member["type"], member["ref"]))
        if not item:
            continue
        tags = item.get("tags", {})
        if item["type"] == "way":
            kind = (
                "room" if tags.get("room") or tags.get("indoor") == "area" else
                "stairs" if tags.get("highway") == "steps" else
                "corridor" if tags.get("highway") in ("footway", "corridor") and
                    (tags.get("indoor") or tags.get("level") or tags.get("tunnel")) else
                "gates" if tags.get("barrier") == "ticket" else None
            )
            points = [nodes[n] for n in item.get("nodes", []) if n in nodes]
            coords = [local_xy(p["lon"], p["lat"], station["pos"]) for p in points]
        elif item["type"] == "node":
            kind = (
                "entrance" if member.get("role") == "entrance" or tags.get("railway") == "subway_entrance" else
                "lift" if tags.get("highway") == "elevator" else
                "gates" if tags.get("barrier") in ("turnstile", "ticket") else None
            )
            coords = [local_xy(item["lon"], item["lat"], station["pos"])]
        else:
            continue
        if not kind or len(coords) < 1:
            continue
        features.append({
            "kind": kind,
            "name": tags.get("name") or tags.get("ref"),
            "level": tags.get("level"),
            "steps": tags.get("step_count"),
            "width": tags.get("width"),
            "oneway": tags.get("oneway"),
            "conveying": tags.get("conveying"),
            "wheelchair": tags.get("wheelchair"),
            "closed": kind == "room" and len(coords) > 2 and coords[0] == coords[-1],
            "points": coords,
        })
    return {
        "station": station["name"],
        "relation": relation_id,
        "source": f"https://www.openstreetmap.org/relation/{relation_id}",
        "features": features,
    }


def main():
    network = json.loads(Path("public/network.json").read_text(encoding="utf8"))
    models = {}
    for relation_id in RELATIONS:
        try:
            result = model(relation_id, network)
            if result:
                models[result["station"]] = result
                print(result["station"], len(result["features"]), "indoor features")
        except Exception as error:
            print("OSM relation unavailable", relation_id, str(error))
        time.sleep(.5)
    output = {
        "source": "OpenStreetMap indoor station relations",
        "license": "Open Database License (ODbL)",
        "attribution": "© OpenStreetMap contributors",
        "retrieved": "2026-12-16",
        "models": models,
    }
    Path("public/station-geometry.json").write_text(
        json.dumps(output, separators=(",", ":"), ensure_ascii=False), encoding="utf8"
    )


if __name__ == "__main__":
    main()
