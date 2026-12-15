#!/usr/bin/env python3
"""Refresh APT sources and hashes together for a dated Debian snapshot."""

import argparse
import hashlib
import re
from datetime import date
from pathlib import Path
from urllib.request import urlopen


def refresh(timestamp):
    directory = Path(__file__).resolve().parent
    sources_file = directory / "debian.sources"
    sources, count = re.subn(r"/\d{8}T\d{6}Z/", f"/{timestamp}/", sources_file.read_text())
    if count == 0:
        raise ValueError(f"No snapshot timestamp found in {sources_file}")
    checksums = []
    for stanza in sources.strip().split("\n\n"):
        fields = dict(line.split(": ", 1) for line in stanza.splitlines())
        for suite in fields["Suites"].split():
            url = fields["URIs"] + f"dists/{suite}/InRelease"
            with urlopen(url.replace("http://", "https://"), timeout=60) as response:
                contents = response.read()
            if not contents.startswith(b"-----BEGIN PGP SIGNED MESSAGE-----"):
                raise ValueError(f"Missing signed release index at {url}")
            filename = url.split("://", 1)[1].replace("/", "_")
            checksums.append(f"{hashlib.sha256(contents).hexdigest()}  {filename}")

    sources_file.write_text(sources)
    (directory / "debian-inrelease.sha256").write_text("\n".join(checksums) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("date", type=date.fromisoformat, help="snapshot date, YYYY-MM-DD")
    refresh(parser.parse_args().date.strftime("%Y%m%dT000000Z"))
