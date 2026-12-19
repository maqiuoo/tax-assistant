import re
import unicodedata
from datetime import date
from functools import lru_cache

from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool

from ..models import (
    FIELDS,
    POLICIES,
    QUESTIONS,
    SOURCES,
    TERMS,
    Catalog,
    Policy,
    Question,
    Source,
    maximum,
)


def detail(key, lang):
    p = POLICIES[key]
    original = TERMS[key]["ja"]
    name = original if lang == "ja" else f"{original}（{TERMS[key][lang]}）"
    sources = [
        Source(
            id=f"{s}-{p['year']}", url=SOURCES[s]["url"], fetched=SOURCES[s]["fetched"]
        )
        for s in p["sources"]
    ]
    return Policy(
        id=key,
        category=p["category"],
        year=p["year"],
        original=original,
        name=name,
        sources=sources,
        stale=any((date.today() - s.fetched).days > 365 for s in sources),
        **{k: p[k][lang] for k in ("summary", "steps", "deadline")},
    )


def catalog(lang):
    fields = {
        k: Question(
            maximum=maximum(k, q),
            group=q["group"],
            type=q["type"],
            label=q["label"][lang],
            options={opt: QUESTIONS["choices"][opt][lang] for opt in q["options"]},
        )
        for k, q in FIELDS.items()
    }
    return Catalog(policies=[detail(k, lang) for k in POLICIES], fields=fields)


def normalize(s):
    return unicodedata.normalize("NFKC", s).lower().strip()


def terms(key):
    t = TERMS[key]
    return [
        normalize(s) for s in [t["ja"], t["zh-Hans"], t["ko"], t["en"], *t["aliases"]]
    ]


@lru_cache
def index():
    db = create_engine(
        "sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
    )
    with db.begin() as conn:
        conn.exec_driver_sql(
            "CREATE VIRTUAL TABLE kb USING fts5(id UNINDEXED, body, tokenize='trigram')"
        )
        for k in POLICIES:
            conn.exec_driver_sql("INSERT INTO kb VALUES (?,?)", (k, " ".join(terms(k))))
    return db


def search(message):
    query = normalize(message)
    # A question about deducting a public premium is more specific than the
    # insurance program's name. "Premiums" alone can also refer to deferral.
    if re.search(r"\bdeduct(?:ing|ion|ions|ible|ed)?\b", query) and re.search(
        r"\b(?:social insurance|national health insurance|pension(?: insurance)?) "
        r"(?:premiums?|contributions?)\b",
        query,
    ):
        return "social"
    exact = [
        (len(term), k)
        for k in POLICIES
        for term in terms(k)
        if (
            re.search(r"\b" + re.escape(term) + r"\b", query)
            if term.isascii()
            else term in query
        )
    ]
    if exact:
        return max(exact)[1]
    # Generic benefit types are insufficient evidence even if just one entry uses them.
    generic = {
        "allowance",
        "deduction",
        "benefit",
        "support",
        "credit",
        "insurance",
        "premium",
        "premiums",
        "pension",
        "national",
    }
    words = [
        w
        for w in re.findall(r"[a-z]{4,}|[一-龥ぁ-んァ-ン가-힣]{3,}", query)
        if w not in generic
    ]
    if not words:
        return None
    with index().connect() as conn:
        hits = conn.exec_driver_sql(
            "SELECT id FROM kb WHERE kb MATCH ? ORDER BY rank",
            (" OR ".join('"' + w + '"' for w in words),),
        ).all()
    return hits[0][0] if len(hits) == 1 else None
