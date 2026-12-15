"""Download catalogue Discord emojis at maximum CDN size, grouped by server."""

import json
import re
from pathlib import Path
from urllib.request import urlopen, Request

URL = "https://raw.githubusercontent.com/pvme/pvme-settings/master/emojis/emojis_v2.json"
data = json.load(urlopen(URL))

categories = []
for category in data["categories"]:
    folder_name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", category["name"]).rstrip(" .") or "_"
    categories.append((Path(folder_name), category["emojis"]))

downloaded_ids = {
    str(emoji["emoji_id"])
    for folder, emojis in categories
    for emoji in emojis
    if emoji.get("emoji_id") and (folder / f'{emoji["id"]}.webp').is_file()
}

for folder, emojis in categories:
    folder.mkdir(exist_ok=True)

    for emoji in emojis:
        if not emoji.get("emoji_id"):
            continue
        emoji_id = str(emoji["emoji_id"])
        if emoji_id in downloaded_ids:
            continue

        path = folder / f'{emoji["id"]}.webp'
        if path.exists():
            continue

        url = f'https://cdn.discordapp.com/emojis/{emoji["emoji_id"]}.webp?size=4096&animated=true'
        request = Request(url, headers={"User-Agent": "Mozilla/5.0"})

        try:
            with urlopen(request, timeout=30) as response:
                path.write_bytes(response.read())
            downloaded_ids.add(emoji_id)
            print(f"Downloaded: {path}")
        except Exception as e:
            print(f"Failed: {path} - {e}")
