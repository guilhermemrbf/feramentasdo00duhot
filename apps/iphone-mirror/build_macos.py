"""Build and smoke-test a local macOS application using the active Python environment."""
import hashlib
import json
from pathlib import Path
import platform
import subprocess
import sys
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parent
NAME = "Fazenda-de-Celulares"


def run(args, **kwargs):
    subprocess.run(args, cwd=ROOT, check=True, **kwargs)


def main():
    if sys.platform != "darwin":
        raise SystemExit("Este pacote exige um Mac com Python 3.12 e Tcl/Tk.")
    mark = ROOT.parents[1] / "public/brand/mark.png"
    output = ROOT / "dist"
    run([sys.executable, "-m", "unittest", "discover"])
    with TemporaryDirectory() as tmp:
        work = Path(tmp)
        run([sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--onedir",
             "--windowed", "--name", NAME, "--osx-bundle-identifier", "com.mousefy.fazenda",
             "--specpath", work, "--workpath", work / "build", "--distpath", output,
             "--icon", mark, "--add-data", f"{mark}:.",
             "--collect-data", "pymobiledevice3", "--collect-all", "pytun_pmd3",
             "--copy-metadata", "pyimg4", "--copy-metadata", "pymobiledevice3",
             ROOT / "espelho.py"])
        app = output / (NAME + ".app")
        executable = app / "Contents/MacOS" / NAME
        report = work / "diagnostico.json"
        run([executable, "--diagnostico", report], timeout=60)
        result = json.loads(report.read_text(encoding="utf-8"))
        if not result.get("hevc") or result.get("usb_error"):
            raise RuntimeError("Falha no diagnóstico do HEVC ou da conexão USB.")
        archive = output / f"{NAME}-macOS-{platform.machine()}.zip"
        run(["/usr/bin/ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", app, archive])
        run(["/usr/bin/unzip", "-tq", archive])
        with archive.open("rb") as source:
            digest = hashlib.file_digest(source, "sha256").hexdigest()
        archive.with_suffix(".zip.sha256").write_text(f"{digest}  {archive.name}\n", encoding="ascii")
        print(archive, digest)


if __name__ == "__main__":
    main()
