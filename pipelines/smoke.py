"""Verify a running Hiyori HTTPS deployment using synthetic inputs only."""

import argparse
import json
import ssl
from http.client import HTTPConnection, HTTPSConnection


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def check(host, ca_file):
    http = HTTPConnection(host, timeout=10)
    try:
        http.request("GET", "/")
        response = http.getresponse()
        require(
            response.status == 308
            and response.getheader("Location") == f"https://{host}/",
            "Expected a redirect to the HTTPS site",
        )
    finally:
        http.close()

    context = ssl.create_default_context(cafile=ca_file)
    https = HTTPSConnection(host, timeout=15, context=context)

    def request(path, payload=None):
        if payload is None:
            https.request("GET", path)
        else:
            https.request(
                "POST", path, json.dumps(payload), {"Content-Type": "application/json"}
            )
        response = https.getresponse()
        body = response.read()
        require(
            response.status == 200 and body,
            f"{path} returned {response.status} or no data",
        )
        if payload is not None:
            require(
                response.getheader("Cache-Control") == "no-store",
                f"{path} cache policy",
            )
        return response, body

    try:
        home, html = request("/")
        require(
            b"Hiyori" in html and home.getheader("Strict-Transport-Security"),
            "Homepage or HSTS",
        )
        _, manifest = request("/manifest.webmanifest")
        require(json.loads(manifest)["display"] == "standalone", "PWA display mode")
        for path in [
            "/sw.js",
            "/registerSW.js",
            "/icon-180.png",
            "/icon-192.png",
            "/icon-512.png",
        ]:
            request(path)

        for lang in ["zh-Hans", "ja", "ko", "en"]:
            _, body = request(f"/api/catalog?lang={lang}")
            policies = json.loads(body)["policies"]
            require(
                policies and all(p["sources"] for p in policies),
                f"{lang} catalog sources",
            )

        _, body = request("/api/evaluate", {"profile": {"domicile": True}})
        verdicts = {v["rule_id"]: v for v in json.loads(body)["verdicts"]}
        require(verdicts["resident"]["status"] == "yes", "Resident rule")

        response, stream = request(
            "/api/chat",
            {"lang": "en", "message": "How do I claim the pension premium deduction?"},
        )
        require(
            response.getheader("Content-Type", "").startswith("text/event-stream"),
            "SSE type",
        )
        text, marker, data = stream.partition(b"event: result\ndata: ")
        require(marker and b"event: text\n" in text, "Missing SSE events")
        result = json.loads(data)
        require(
            result["focus"] == "social"
            and result["citations"]
            and result["calls"] == 0,
            "Expected a sourced answer without a model call",
        )
    finally:
        https.close()
    print("Passed: HTTPS redirect, TLS, PWA, four catalogs, evaluation and SSE chat")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("hostname", help="Site hostname without scheme, port or path")
    parser.add_argument("--ca-file", help="Local rehearsal CA certificate")
    args = parser.parse_args()
    check(args.hostname, args.ca_file)
