#!/usr/bin/env python3
"""Copy Hugo's output into Android assets and make its URLs WebView-safe.

Usage: python3 android/package_web.py SOURCE_DIR DESTINATION_DIR
The source is a normal Hugo build. The destination is generated at build time and
is intentionally not committed.
"""
from pathlib import Path
import re
import shutil
import sys

ASSET_ORIGIN = "https://appassets.androidplatform.net/assets/www/"


def rewrite_html(text: str) -> str:
    # Hugo emits root-relative URLs. In the APK they must point at the local
    # asset origin instead of the phone's filesystem root.
    # Hugo's minifier removes optional quotes, so handle both quoted and
    # unquoted attributes rather than relying on one HTML formatting style.
    text = re.sub(
        r'(\b(?:src|href)=)(["\']?)/',
        lambda match: match.group(1) + match.group(2) + ASSET_ORIGIN,
        text,
    )
    text = re.sub(
        r'url\((["\']?)/',
        lambda match: 'url(' + match.group(1) + ASSET_ORIGIN,
        text,
    )
    # This URL is used by a dynamic import inside the bundled main module.
    text = re.sub(
        r'("stage"\s*:\s*["\'])/js/',
        lambda match: match.group(1) + ASSET_ORIGIN + 'js/',
        text,
    )
    return text


def rewrite_css(text: str) -> str:
    # The stylesheet lives in /css, so absolute URLs are simplest here too.
    text = re.sub(
        r'url\((["\']?)/',
        lambda match: 'url(' + match.group(1) + ASSET_ORIGIN,
        text,
    )
    return text


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    source = Path(sys.argv[1])
    destination = Path(sys.argv[2])
    if not (source / "index.html").is_file():
        raise SystemExit(f"No index.html found in {source}")
    if destination.exists():
        shutil.rmtree(destination)
    destination.mkdir(parents=True)

    for item in source.rglob("*"):
        if not item.is_file():
            continue
        relative = item.relative_to(source)
        target = destination / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        if relative.suffix == ".html":
            target.write_text(rewrite_html(item.read_text(encoding="utf-8")), encoding="utf-8")
        elif relative.suffix == ".css":
            target.write_text(rewrite_css(item.read_text(encoding="utf-8")), encoding="utf-8")
        else:
            shutil.copy2(item, target)

    print(f"Packaged web assets in {destination}")


if __name__ == "__main__":
    main()
