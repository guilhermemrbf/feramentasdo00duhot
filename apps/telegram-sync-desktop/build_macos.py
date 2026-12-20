"""Build and smoke-test a local macOS application using the active Python environment."""
import hashlib
from pathlib import Path
import platform
import subprocess
import sys
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parent
NAME = "TelegramSync"


def run(args, **kwargs):
    subprocess.run(args, cwd=ROOT, check=True, **kwargs)


def main():
    if sys.platform != "darwin":
        raise SystemExit("Este pacote exige um Mac com Python 3.12 e Tcl/Tk.")
    mark = ROOT.parents[1] / "public/brand/mark.png"
    output = ROOT / "dist"
    run([sys.executable, "-m", "unittest", "discover", "-s", "tests"])
    with TemporaryDirectory() as tmp:
        work = Path(tmp)
        run([sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--onedir",
             "--windowed", "--name", NAME, "--osx-bundle-identifier", "com.mousefy.telegram-sync",
             "--specpath", work, "--workpath", work / "build", "--distpath", output,
             "--icon", mark, "--add-data", f"{mark}:assets",
             "--collect-all", "telethon", "--hidden-import", "keyring.backends.macOS",
             "--copy-metadata", "keyring",
             ROOT / "main.py"])
        app = output / (NAME + ".app")
        executable = app / "Contents/MacOS" / NAME
        run([executable, "--self-test"], timeout=120)
        archive = output / f"{NAME}-macOS-{platform.machine()}.zip"
        run(["/usr/bin/ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", app, archive])
        run(["/usr/bin/unzip", "-tq", archive])
        with archive.open("rb") as source:
            digest = hashlib.file_digest(source, "sha256").hexdigest()
        archive.with_suffix(".zip.sha256").write_text(f"{digest}  {archive.name}\n", encoding="ascii")
        print(archive, digest)


if __name__ == "__main__":
    main()
