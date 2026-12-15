"""Upload docs/appstore/<locale>/*.png as the 6.9-inch iPhone screenshots of the
editable App Store version, replacing what is there.

Env: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8, ASC_APP_ID
"""

import hashlib
import os
import sys
import time
from pathlib import Path

import jwt
import requests

API = "https://api.appstoreconnect.apple.com/v1"
SET_TYPE = "APP_IPHONE_67"


def token():
    now = int(time.time())
    return jwt.encode({"iss": os.environ["ASC_ISSUER_ID"], "iat": now, "exp": now + 1200, "aud": "appstoreconnect-v1"},
                      os.environ["ASC_KEY_P8"].strip() + "\n", algorithm="ES256",
                      headers={"kid": os.environ["ASC_KEY_ID"], "typ": "JWT"})


S = requests.Session()
S.headers["Authorization"] = f"Bearer {token()}"


def call(method, path, **kw):
    r = S.request(method, path if path.startswith("http") else API + path, **kw)
    if r.status_code >= 300:
        sys.exit(f"{method} {path}: {r.status_code} {r.text[:500]}")
    return r.json() if r.text else {}


def main(root):
    app = os.environ["ASC_APP_ID"]
    versions = call("GET", f"/apps/{app}/appStoreVersions", params={"filter[platform]": "IOS", "limit": 10})["data"]
    editable = [v for v in versions if v["attributes"]["appStoreState"] in
                ("PREPARE_FOR_SUBMISSION", "DEVELOPER_REJECTED", "REJECTED", "METADATA_REJECTED")]
    if not editable:
        sys.exit("No editable App Store version")
    version = editable[0]
    print("Version", version["attributes"]["versionString"])
    locs = call("GET", f"/appStoreVersions/{version['id']}/appStoreVersionLocalizations")["data"]
    for loc in locs:
        tag = loc["attributes"]["locale"]
        folder = Path(root) / tag
        if not folder.is_dir():
            print("skip", tag)
            continue
        sets = call("GET", f"/appStoreVersionLocalizations/{loc['id']}/appScreenshotSets")["data"]
        shot_set = next((s for s in sets if s["attributes"]["screenshotDisplayType"] == SET_TYPE), None)
        if shot_set:
            for old in call("GET", f"/appScreenshotSets/{shot_set['id']}/appScreenshots")["data"]:
                call("DELETE", f"/appScreenshots/{old['id']}")
        else:
            shot_set = call("POST", "/appScreenshotSets", json={"data": {
                "type": "appScreenshotSets", "attributes": {"screenshotDisplayType": SET_TYPE},
                "relationships": {"appStoreVersionLocalization": {"data": {"type": "appStoreVersionLocalizations", "id": loc["id"]}}}}})["data"]
        for path in sorted(folder.glob("*.png")):
            data = path.read_bytes()
            shot = call("POST", "/appScreenshots", json={"data": {
                "type": "appScreenshots", "attributes": {"fileName": path.name, "fileSize": len(data)},
                "relationships": {"appScreenshotSet": {"data": {"type": "appScreenshotSets", "id": shot_set["id"]}}}}})["data"]
            for op in shot["attributes"]["uploadOperations"]:
                headers = {h["name"]: h["value"] for h in op.get("requestHeaders") or []}
                r = requests.request(op["method"], op["url"], headers=headers,
                                     data=data[op["offset"]:op["offset"] + op["length"]])
                r.raise_for_status()
            call("PATCH", f"/appScreenshots/{shot['id']}", json={"data": {
                "type": "appScreenshots", "id": shot["id"],
                "attributes": {"uploaded": True, "sourceFileChecksum": hashlib.md5(data).hexdigest()}}})
            print(tag, path.name, "uploaded")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "docs/appstore")
