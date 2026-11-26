import json
import re
from pathlib import Path

import yaml


app = Path(__file__).resolve().parents[1] / "update_center"
manifest = yaml.safe_load((app / "config.yaml").read_text(encoding="utf-8"))
repository = yaml.safe_load((app.parent / "repository.yaml").read_text(encoding="utf-8"))
package = json.loads((app / "package.json").read_text(encoding="utf-8"))
platforms = {"amd64": "linux/amd64", "aarch64": "linux/arm64"}
version = manifest["version"]
image = manifest["image"]
architectures = manifest["arch"]

if not isinstance(version, str) or not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?", version):
    raise SystemExit("App version must be a versioned OCI tag.")
if version != package["version"]:
    raise SystemExit("config.yaml and package.json versions differ.")
if manifest["slug"] != app.name or manifest["url"] != repository["url"]:
    raise SystemExit("The app slug and URL must match its directory and repository.")
if not re.fullmatch(r"ghcr\.io/[a-z0-9_-]+/[a-z0-9._-]+", image):
    raise SystemExit("config.yaml must specify an untagged GHCR image.")
if not architectures or len(architectures) != len(set(architectures)) or set(architectures) - platforms.keys():
    raise SystemExit("Every declared HAOS architecture must map to one OCI platform.")

print(f"version={version}")
print(f"image={image}")
print(f"platforms={','.join(platforms[arch] for arch in architectures)}")
