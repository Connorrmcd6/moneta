"""Build the Python HTTP backend as a self-contained platform binary."""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DIST = ROOT / "dist" / "sidecar" / "budget-backend"


def main() -> None:
    """Build backend and its local UI assets with the uv-managed Python."""
    command = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onefile",
        "--name",
        "budget-backend",
        "--distpath",
        str(DIST),
    ]
    for source, destination in (
        ("frontend/renderer", "renderer"),
        ("frontend/vendor", "vendor"),
    ):
        command.extend(("--add-data", f"{ROOT / source}{os.pathsep}{destination}"))
    command.append(str(ROOT / "backend" / "main.py"))
    subprocess.run(command, cwd=ROOT, check=True)


if __name__ == "__main__":
    main()
