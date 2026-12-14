"""Create a clean ZIP beside the extension folder, without test artifacts."""
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(__file__).resolve().parents[1]
version = json.loads((root / "manifest.json").read_text(encoding="utf-8"))["version"]
destination = root.parent / f"PersistentElementZapper-{version}.zip"
excluded = {".test-artifacts", "node_modules", ".git", "__pycache__"}

with ZipFile(destination, "w", ZIP_DEFLATED) as archive:
    for file in sorted(root.rglob("*")):
        if file.is_file() and not any(part in excluded for part in file.relative_to(root).parts):
            archive.write(file, Path("PersistentElementZapper") / file.relative_to(root))

with ZipFile(destination) as archive:
    assert archive.testzip() is None
    assert "PersistentElementZapper/manifest.json" in archive.namelist()
    print(f"Created {destination} ({len(archive.namelist())} files, {destination.stat().st_size:,} bytes)")
