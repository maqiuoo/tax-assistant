"""Check a fixed, curated list of Japanese government publications."""

import hashlib
import json
import sys
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit
from urllib.robotparser import RobotFileParser

import httpx
import pymupdf
import trafilatura
import yaml

DATA = Path(__file__).resolve().parents[1] / "data"
HOSTS = {
    "www.nta.go.jp",
    "www.nenkin.go.jp",
    "www.cfa.go.jp",
    "www.kyoukaikenpo.or.jp",
    "www.hellowork.mhlw.go.jp",
    "www.mext.go.jp",
    "www.mhlw.go.jp",
}
AGENT = "TaxAssistantSourceReview"


def allowed(url):
    parts = urlsplit(url)
    return parts.scheme == "https" and parts.netloc in HOSTS


def fetch(client, url, robots):
    assert allowed(url), url
    origin = "https://" + urlsplit(url).netloc
    if origin not in robots:
        res = client.get(origin + "/robots.txt")
        parser = RobotFileParser()
        if res.status_code not in (404, 410):
            res.raise_for_status()
            parser.parse(res.text.splitlines())
        else:
            parser.allow_all = True
        robots[origin] = parser
    if not robots[origin].can_fetch(AGENT, url):
        raise ValueError("Disallowed")
    res = client.get(url)
    res.raise_for_status()
    if res.content.startswith(b"%PDF"):
        with pymupdf.open(stream=res.content, filetype="pdf") as doc:
            return "\n".join(page.get_text() for page in doc)
    return trafilatura.extract(res.content, include_tables=True) or ""


def main():
    archive = DATA / "sources.json"
    old = json.loads(archive.read_text()) if archive.exists() else {}
    pending = []
    robots = {}
    with httpx.Client(headers={"User-Agent": AGENT}, timeout=20) as client:
        for key, url in yaml.safe_load((DATA / "urls.yaml").read_text()).items():
            try:
                content = fetch(client, url, robots)
                if len(content) < 100:
                    raise ValueError("Empty page")
                digest = hashlib.sha256(content.encode()).hexdigest()
                if "--review" in sys.argv:
                    out = Path("review")
                    out.mkdir(exist_ok=True)
                    (out / f"{key}.txt").write_text(content)
                if "--accept" in sys.argv and key in sys.argv:
                    old[key] = dict(
                        url=url, sha256=digest, fetched=date.today().isoformat()
                    )
                if old.get(key, {}).get("sha256") != digest or old[key]["url"] != url:
                    pending.append(key)
                print(key, len(content), content[:40], flush=True)
            except Exception as exc:
                pending.append(key)
                print(key, str(exc)[:120], flush=True)
    if "--accept" in sys.argv:
        archive.write_text(json.dumps(old, indent=2) + "\n")
    if pending:
        sys.exit("Review: " + ", ".join(pending))


if __name__ == "__main__":
    main()
