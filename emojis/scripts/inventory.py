from pathlib import Path

extensions = {".webp", ".png", ".gif", ".jpg", ".jpeg", ".avif"}
lines = []
total = 0

for folder in sorted(Path.cwd().iterdir()):
    if not folder.is_dir():
        continue

    images = sorted(
        f.name for f in folder.iterdir()
        if f.is_file() and f.suffix.lower() in extensions
    )

    total += len(images)
    lines.append(f"\n{folder.name} ({len(images)} emojis)")
    lines.extend(images)

lines.insert(0, f"Total Discord emojis: {total}")

output = "\n".join(lines)
Path("emoji_inventory.txt").write_text(output, encoding="utf-8")
print(output)
