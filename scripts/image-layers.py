"""Extract regular files from Docker save archives for offline secret scanning."""
import json
import shutil
import sys
import tarfile
from pathlib import Path

target = Path(sys.argv[2])
target.mkdir(mode=0o700)
seen = set()
with tarfile.open(sys.argv[1]) as archive:
    for index, image in enumerate(json.load(archive.extractfile("manifest.json"))):
        (target / f"config-{index}.json").write_bytes(archive.extractfile(image["Config"]).read())
        for name in image["Layers"]:
            if name in seen:
                continue
            seen.add(name)
            with tarfile.open(fileobj=archive.extractfile(name), mode="r|*") as layer:
                for member in layer:
                    if not member.isfile():
                        continue
                    path = Path(member.name)
                    if path.is_absolute() or ".." in path.parts:
                        raise ValueError("Unsafe layer path")
                    dest = target / str(len(seen)) / path
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    with dest.open("xb") as out:
                        shutil.copyfileobj(layer.extractfile(member), out)
if not seen:
    raise ValueError("Empty image set")
print("Extracted", len(seen), "distinct image layers")
