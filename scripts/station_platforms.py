"""Download TfL's detailed station feed and extract Tube platform identifiers."""
import csv
import io
import json
import re
import urllib.request
import zipfile
from pathlib import Path

SOURCE_URL = "https://api.tfl.gov.uk/stationdata/tfl-stationdata-detailed.zip"
LINE_IDS = {
    "bakerloo", "central", "circle", "district", "hammersmith-city", "jubilee",
    "metropolitan", "northern", "piccadilly", "victoria", "waterloo-city",
}
DIRECTIONS = {"NB": "Northbound", "SB": "Southbound", "EB": "Eastbound", "WB": "Westbound"}


def read_csv(archive, filename):
    return csv.DictReader(io.TextIOWrapper(archive.open(filename), encoding="utf-8-sig"))


def extract(data):
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        platform_metadata = {
            row["UniqueId"]: row
            for row in read_csv(archive, "Platforms.csv")
        }
        feed_info = next(read_csv(archive, "FeedInfo.csv"))
        retrieved = feed_info["FeedStartDate"].split("T", 1)[0]
        stations = {}
        for row in read_csv(archive, "PlatformServices.csv"):
            line_id = row["Line"].strip().lower()
            station_id = row["StopAreaNaptanCode"].strip()
            if line_id not in LINE_IDS or not station_id:
                continue

            platform_id = row["PlatformUniqueId"].strip()
            metadata = platform_metadata.get(platform_id, {})
            parts = platform_id.split("-")
            number_token = next((part for part in parts if part.startswith("Plat")), "")
            number = number_token[4:] if number_token else ""
            if not number:
                number = metadata.get("PlatformNumber", "")
            if number.isdigit():
                number = str(int(number))
            direction = next((DIRECTIONS[part] for part in parts if part in DIRECTIONS), "")
            if not direction:
                direction = metadata.get("CardinalDirection", "")
            if not number:
                continue

            record = {
                "lineId": line_id,
                "direction": direction or None,
                "number": number,
                "platformId": platform_id,
            }
            records = stations.setdefault(station_id, {})
            records[(line_id, platform_id)] = record

    return {
        "source": "TfL Detailed Step-Free Station Topology Feed",
        "sourceUrl": SOURCE_URL,
        "attribution": "Data provided by Transport for London",
        "retrieved": retrieved,
        "stations": {
            station_id: sorted(records.values(), key=lambda item: (item["lineId"], item["direction"] or "", int(re.sub(r"\D", "", item["number"]) or 0)))
            for station_id, records in sorted(stations.items())
        },
    }


def main():
    request = urllib.request.Request(SOURCE_URL, headers={"User-Agent": "TubeAtlas/1.0 (public data viewer)"})
    with urllib.request.urlopen(request, timeout=60) as response:
        output = extract(response.read())
    Path("public/station-platforms.json").write_text(
        json.dumps(output, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8"
    )
    print(output["retrieved"], sum(map(len, output["stations"].values())), "Tube platform records")


if __name__ == "__main__":
    main()
