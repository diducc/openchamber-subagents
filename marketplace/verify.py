"""Validate the built extension without authenticating or publishing."""
import hashlib
import json
import pathlib
import sys
import xml.etree.ElementTree as ET
import zipfile

version = sys.argv[1]
file = pathlib.Path(__file__).resolve().parents[1] / "marketplace-output" / f"agent-center-{version}.vsix"
with zipfile.ZipFile(file) as package:
    assert package.testzip() is None, "corrupt ZIP"
    names = set(package.namelist())
    manifest = json.loads(package.read("extension/package.json"))
    assert (manifest["publisher"], manifest["name"], manifest["version"]) == ("diducc", "agent-center", version)
    assert manifest["license"] == "MIT"
    assert manifest["engines"]["vscode"]
    assert "extension/" + manifest["main"].removeprefix("./") in names
    prefix = "extension/dist/webview/"
    assert prefix + "index.html" in names
    webview = json.loads(package.read(prefix + "manifest.json"))
    assert any(chunk.get("isEntry") for chunk in webview.values())
    for chunk in webview.values():
        for asset in [chunk["file"], *chunk.get("css", []), *chunk.get("assets", [])]:
            assert prefix + asset in names, asset
    assert b"openchamber.openAgentControlCenter" in package.read("extension/dist/extension.js")
    assert any(b"Agent Center" in package.read(n) for n in names if n.startswith(prefix) and n.endswith(".js"))
    assert any(c["command"] == "openchamber.openAgentControlCenter" for c in manifest["contributes"]["commands"])
    assert "extension/assets/agent-center-orbit.webp" in names
    assert package.read("extension/" + manifest["icon"]).startswith(b"\x89PNG\r\n\x1a\n")
    for view in manifest["contributes"]["viewsContainers"]["activitybar"]:
        assert "extension/" + view["icon"] in names
    assert b"MIT" in package.read("extension/LICENSE.txt")
    assert b"Ghostty" in package.read("extension/THIRD-PARTY-NOTICES.txt")
    assert b"unofficial" in package.read("extension/readme.md")
    identity = ET.fromstring(package.read("extension.vsixmanifest")).find(".//{*}Identity")
    assert identity is not None
    assert identity.attrib["Publisher"] == "diducc"
    assert identity.attrib["Id"] == "agent-center"
    assert identity.attrib["Version"] == version
    assert not any("/node_modules/" in n or "/.git/" in n or pathlib.PurePosixPath(n).name in (".env", ".env.local") for n in names)
print(f"Verified {file.name}: {file.stat().st_size:,} bytes")
print("SHA256:", hashlib.file_digest(file.open("rb"), "sha256").hexdigest())
