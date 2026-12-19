import json
import os
import time
from collections import OrderedDict, deque

from fastapi import FastAPI, HTTPException
from fastapi import Request as HTTPRequest
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from .agent import respond
from .kb import catalog, detail
from .models import (
    DATA,
    FIELDS,
    TERMS,
    Catalog,
    Chat,
    Language,
    Policy,
    Request,
    Result,
    Turn,
    sensitive,
)
from .rules import assess

app = FastAPI(title="Hiyori", version="1.0", docs_url=None, redoc_url=None)
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("ORIGINS", "http://localhost:5173").split(","),
    allow_methods=["POST", "GET"],
    allow_headers=["Content-Type"],
)
buckets = OrderedDict()


@app.middleware("http")
async def guard(request: HTTPRequest, call_next):
    if request.method == "POST":
        now = time.monotonic()
        address = request.client.host if request.client else "local"
        bucket = buckets.setdefault(address, deque())
        buckets.move_to_end(address)
        if len(buckets) > 4096:
            buckets.popitem(last=False)
        while bucket and bucket[0] < now - 60:
            bucket.popleft()
        if len(bucket) >= 90:
            return JSONResponse({"error": "rate"}, 429)
        bucket.append(now)
        body = bytearray()
        async for chunk in request.stream():
            if len(body) + len(chunk) > 16384:
                return JSONResponse({"error": "size"}, 413)
            body.extend(chunk)
        request._body = bytes(body)
    response = await call_next(request)
    if request.method == "POST":
        response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    return JSONResponse({"error": "invalid"}, 422)


def validate(req):
    if any(k not in FIELDS for k in req.skipped):
        raise HTTPException(422)


@app.get("/api/catalog")
async def get_catalog(lang: Language = "zh-Hans") -> Catalog:
    return catalog(lang)


@app.get("/api/glossary")
async def glossary(lang: Language = "zh-Hans"):
    return {
        k: {
            "ja": v["ja"],
            "translation": v[lang],
            "verified": v["verified"],
            "source": v["source"],
        }
        for k, v in TERMS.items()
    }


@app.get("/api/policies/{key}")
async def policy(key: str, lang: Language = "zh-Hans") -> Policy:
    if key not in TERMS:
        raise HTTPException(404)
    return detail(key, lang)


@app.post("/api/evaluate", response_model_exclude_none=True)
async def evaluate(req: Request) -> Result:
    validate(req)
    return assess(req.profile, req.skipped)


@app.post(
    "/api/chat",
    responses={
        200: {
            "model": Turn,
            "description": "SSE text events followed by a result event containing Turn",
        }
    },
)
async def chat(req: Chat):
    validate(req)
    if sensitive(req.message) or (req.field and req.field not in FIELDS):
        raise HTTPException(422)

    async def events():
        turn = await respond(req)
        for start in range(0, len(turn.text), 24):
            yield (
                "event: text\ndata: "
                + json.dumps(turn.text[start : start + 24], ensure_ascii=False)
                + "\n\n"
            )
        yield "event: result\ndata: " + turn.model_dump_json(exclude_none=True) + "\n\n"

    return StreamingResponse(
        events(), media_type="text/event-stream", headers={"X-Accel-Buffering": "no"}
    )


if __name__ == "__main__":
    (DATA.parent / "openapi.json").write_text(
        json.dumps(app.openapi(), ensure_ascii=False, indent=2) + "\n"
    )
elif (web := DATA.parent / "apps/web/dist").is_dir():
    app.mount("/", StaticFiles(directory=web, html=True))
