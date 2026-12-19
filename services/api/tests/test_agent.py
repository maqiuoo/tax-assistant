import json
from collections import OrderedDict

import httpx
import pytest
import yaml
from fastapi.testclient import TestClient
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from services.api.app import llm
from services.api.app.agent import amount
from services.api.app.kb import detail
from services.api.app.main import app
from services.api.app.models import DATA, Profile, Turn
from services.api.app.rules import evaluate

client = TestClient(app)


@pytest.fixture(autouse=True)
def rate_buckets(monkeypatch):
    counters = OrderedDict()
    monkeypatch.setattr("services.api.app.main.buckets", counters)
    return counters


def test_proxy_limits_use_distinct_forwarded_clients(rate_buckets):
    proxy = "192.0.2.5"
    forwarded = TestClient(
        ProxyHeadersMiddleware(app, trusted_hosts=proxy), client=(proxy, 8000)
    )
    for ip in ("198.51.100.1", "198.51.100.2"):
        forwarded.post("/api/evaluate", json={}, headers={"X-Forwarded-For": ip})
    assert list(rate_buckets) == ["198.51.100.1", "198.51.100.2"]


def chat(**kw):
    response = client.post("/api/chat", json=kw)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    chunks = response.text.strip().split("\n\n")
    turn = Turn.model_validate_json(chunks.pop().split("data: ")[1])
    assert (
        "".join(json.loads(block.split("data: ")[1]) for block in chunks) == turn.text
    )
    return turn


@pytest.mark.parametrize(
    "lang,message,key", yaml.safe_load((DATA / "golden/chats.yaml").read_text())
)
def test_scripts(lang, message, key):
    turn = chat(lang=lang, message=message, profile={"city": "PRIVATE"})
    assert turn.lang == lang and turn.focus == key
    assert "PRIVATE" not in turn.text
    assert 0 < len(turn.questions) <= 3
    if key:
        policy = detail(key, lang)
        assert policy.name in turn.text and (
            policy.summary in turn.text or policy.steps in turn.text
        )
        assert turn.citations == [s.id for s in policy.sources]
        assert all(s in turn.text for s in turn.citations)
    else:
        assert not turn.citations
        assert {
            "en": "verify",
            "ja": "確認できません",
            "ko": "확인할 수 없습니다",
            "zh-Hans": "无法确认",
        }[lang] in turn.text


def test_no_key_and_skip(monkeypatch):
    for name in llm.PROVIDERS:
        monkeypatch.delenv(name.upper() + "_API_KEY", raising=False)
    turn = chat(patch={"domicile": True}, skipped=["work"])
    assert turn.questions[0] == "married"
    turn = chat(message="我在东京，配偶没有收入，有汇款。", ai=True)
    assert turn.profile.spouse_income is None and turn.suggestion.spouse_income == 0
    assert turn.suggestion.prefecture == "東京都"
    assert chat(field="income", message="四百多万").suggestion is None
    assert chat(message="医療費控除の手続き", lang="en", ai=True).lang == "ja"


@pytest.mark.parametrize(
    "message,married",
    [
        ("unmarried", False),
        ("I am not married", False),
        ("結婚していません", False),
        ("結婚していない", False),
        ("I'm married", True),
        ("Yes, I’m married", True),
        ("Yes, I am legally married", True),
        ("Yes, married", True),
        ("I live in Tokyo. I'm single.", False),
        ("I’m married and we live on a single income.", True),
        ("We file a single return. I'm unmarried.", False),
        ("No, I'm not married", False),
        ("結婚しています", True),
    ],
)
def test_marital_status(message, married):
    turn = chat(field="married", message=message)
    assert turn.suggestion.married is married
    assert turn.profile.married is None


@pytest.mark.parametrize(
    "message",
    [
        "I don’t know if I’m legally married",
        "I am not sure if I am single",
        "I'm married?",
        "I'm married, I think",
        "No, I'm married",
        "If I'm married, what changes?",
        "I'm married. I'm single.",
        "I’m married. Actually, I’m single.",
        "I'm single. Correction: I'm legally married.",
        "I’m single. Actually, I got married last month.",
        "I'm married. Actually, I got divorced last month.",
    ],
)
def test_uncertain_marital_status(message):
    turn = chat(field="married", message=message)
    assert turn.suggestion is None
    assert turn.profile.married is None


@pytest.mark.parametrize("separator", [". ", " and ", ", "])
def test_combined_marital_status(separator):
    turn = chat(
        field="married", message=f"I’m married{separator}My spouse has no income."
    )
    assert turn.suggestion.model_dump(exclude_none=True) == {
        "married": True,
        "spouse_income": 0,
    }
    assert turn.profile.married is None and turn.profile.spouse_income is None


def test_work_reply_with_do_as_main_verb():
    turn = chat(message="I'm a student, do part-time work, and live in Tokyo")
    assert turn.suggestion.work == "student"
    assert turn.suggestion.prefecture == "東京都"
    assert chat(message="As a student, do I qualify for a grant").suggestion is None


def test_japanese_work_reply():
    turn = chat(field="work", message="会社員ですから、平日に働きます。")
    assert turn.suggestion.work == "employee"
    assert chat(field="work", message="会社員ですか。").suggestion is None
    assert chat(field="work", message="アルバイトでも会社員ですかね").suggestion is None


def test_validation():
    for body in (
        {"message": "ＡＢ１２３４５６７８ＣＤ"},
        {"message": "1234-5678-9012"},
        {"profile": {"income": True}},
        {"message": "x" * 501},
        {"profile": {"domicile": "yes"}},
    ):
        response = client.post("/api/chat", json=body)
        assert response.status_code == 422 and "input" not in response.text
    assert client.post("/api/evaluate", content=b"x" * 20000).status_code == 413
    assert client.get("/api/policies/invalid").status_code == 404


@pytest.mark.parametrize(
    "text,expected",
    [
        ("４５０万", 4500000),
        ("1.5 million", 1500000),
        ("10만", 100000),
        ("1,2", None),
        ("四百五十万", 4500000),
        ("四百五万", None),
        ("十万", 100000),
    ],
)
def test_amount(text, expected):
    assert amount(text) == expected


def test_dependents():
    profile = Profile(
        domicile=True,
        relative=True,
        rel_age=14,
        dependents=[
            {
                "rel_age": 19,
                "rel_income": 500000,
                "rel_business": False,
                "rel_country": "japan",
            }
        ],
    )
    verdict = next(v for v in evaluate(profile) if v.rule_id == "dependent")
    assert verdict.status == "yes"
    assert any(r.params.get("person") == 2 for r in verdict.reasons)
    turn = chat(
        patch={
            "domicile": True,
            "relative": True,
            "rel_age": 14,
            "dependents": [
                {
                    "rel_age": 32,
                    "rel_country": "abroad",
                    "rel_income": 0,
                    "rel_business": False,
                    "remit": 10000,
                }
            ],
        }
    )
    pending = next(v for v in turn.verdicts if v.rule_id == "dependent")
    assert pending.status == "unknown" and pending.missing == ["dependents.0.exception"]
    assert chat(message="失业基本津贴怎么办理").focus == "job"


def test_routing(monkeypatch):
    llm.cache.clear()
    llm.buckets.clear()
    for name in llm.PROVIDERS:
        monkeypatch.setenv(name.upper() + "_API_KEY", "fixture")
        monkeypatch.setenv(name.upper() + "_MODEL", "fixture")
    monkeypatch.setenv("EXPLAIN_CHAIN", "groq,gemini")
    responses = [429, '{"choice":"forged"}', '{"choice":"steps"}']

    async def answer(self, url, **kwargs):
        assert "PRIVATE" not in str(kwargs) and "3456789" not in str(kwargs)
        item = responses.pop(0)
        request = httpx.Request("POST", url)
        return httpx.Response(
            429 if item == 429 else 200,
            json={"choices": [{"message": {"content": item}}]},
            request=request,
        )

    monkeypatch.setattr(httpx.AsyncClient, "post", answer)
    for calls in (3, 0):
        turn = chat(
            message="medical PRIVATE", lang="en", ai=True, profile={"income": 3456789}
        )
        assert turn.calls == calls and detail("medical", "en").steps in turn.text
    assert not responses
    llm.cache.clear()
