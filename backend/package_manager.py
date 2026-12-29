"""Isolated per-project package manifest management (never installs on the main app server)."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

Ecosystem = Literal["python", "node", "java", "cpp"]

MANIFEST_BY_ECOSYSTEM: dict[str, tuple[str, str]] = {
    "python": ("requirements.txt", "Foros-Creation-AI/Packages/Python"),
    "node": ("package.json", "Foros-Creation-AI/Packages/NodeJS"),
    "java": ("pom.xml", "Foros-Creation-AI/Packages/Java"),
}


@dataclass
class PackagePlan:
    ecosystem: Ecosystem
    package_name: str
    install_command: str | None
    drive_manifest_folder: str | None
    allowed_on_main_server: bool
    note: str


def plan_isolated_install(ecosystem: Ecosystem, package_name: str) -> PackagePlan:
    clean_pkg = "".join(ch for ch in (package_name or "").strip() if ch.isalnum() or ch in "-_./@=<>~^")
    if not clean_pkg:
        return PackagePlan(ecosystem, "", None, None, False, "Invalid package name.")

    if ecosystem == "python":
        return PackagePlan(
            ecosystem="python",
            package_name=clean_pkg,
            install_command=f"pip install {clean_pkg}",
            drive_manifest_folder="Foros-Creation-AI/Packages/Python",
            allowed_on_main_server=False,
            note="Install runs inside the isolated worker virtualenv and saves requirements.txt to Google Drive.",
        )
    if ecosystem == "node":
        return PackagePlan(
            ecosystem="node",
            package_name=clean_pkg,
            install_command=f"npm install {clean_pkg}",
            drive_manifest_folder="Foros-Creation-AI/Packages/NodeJS",
            allowed_on_main_server=False,
            note="Install runs inside the isolated project directory and saves package.json/package-lock.json to Google Drive.",
        )
    if ecosystem == "java":
        return PackagePlan(
            ecosystem="java",
            package_name=clean_pkg,
            install_command=f"mvn dependency:get -Dartifact={clean_pkg}",
            drive_manifest_folder="Foros-Creation-AI/Packages/Java",
            allowed_on_main_server=False,
            note="Maven/Gradle builds operate only inside an isolated sandbox worker containing OpenJDK.",
        )
    return PackagePlan(
        ecosystem="cpp",
        package_name=clean_pkg,
        install_command=None,
        drive_manifest_folder=None,
        allowed_on_main_server=False,
        note="System C/C++ headers require a dedicated isolated sandbox image.",
    )
