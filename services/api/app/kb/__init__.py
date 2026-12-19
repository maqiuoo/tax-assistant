import re
import unicodedata
from datetime import date
from functools import lru_cache

from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool

from ..models import (
    FIELDS,
    LANGS,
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


def asks_about_premium_deduction(query, *, direct_only, require_public):
    owner = r"(?:my |our |the )?(?:[a-z]+['’]s )?"
    # Qualify only the plan being deducted. A payment source such as
    # "from my pension" must remain intact to distinguish withholding.
    pension = r"(?:national|public) pension"
    if not require_public:
        pension = rf"(?:{pension}|pension)"
    premium = (
        rf"(?:social insurance|national health insurance|{pension}(?: insurance)?) "
        r"(?:premiums?|contributions?)"
    )
    collection = (
        rf"(?: deducted| withheld| deductions?)? from {owner}"
        r"(?:(?:(?:private|national|public) )?pension|salary|paycheck|payroll|wages|pay)\b"
    )
    # Keep the tax predicate in "premiums withheld from my pay are deductible".
    # Collection alone doesn't establish a tax question.
    query = re.sub(
        rf"\b({premium}){collection}(?= (?:(?:is|are) )?(?:tax[ -])?deductible\b)",
        r"\1",
        query,
    )
    if re.search(rf"\b{premium}{collection}", query):
        return False
    request = rf"(?:deduct|(?:claim (?:a |the )?(?:tax )?)?deductions? (?:for|on|of)) {owner}{premium}\b"
    if direct_only:
        return re.search(rf"\b(?:can|could|may|do|should) (?:i|we) {request}", query)
    return re.search(
        rf"\b{request}|"
        rf"\b{premium} (?:(?:is|are) )?(?:tax[ -])?(?:deductible|deductions?)\b",
        query,
    )


def search(message):
    query = normalize(message)
    excluded_plans = re.search(
        r"\b(?:private|personal|individual|corporate|occupational|foreign|overseas)"
        r"(?:[ -](?:japanese|retirement|company|sector|supplementary))*[ -]pensions?\b",
        query,
    )
    exact = [
        (len(term), k, term)
        for k in POLICIES
        for term in terms(k)
        if (
            re.search(r"\b" + re.escape(term) + r"\b", query)
            if term.isascii()
            else term in query
        )
    ]
    # Prefer the subject of a direct question to background such as
    # "while on unemployment". A conditional "if I deduct" stays secondary.
    _, match, term = max(exact, default=(0, None, ""))
    family_member = term in {"spouse", "dependent", "child", "kids"}
    competing_policy = match not in (None, "insurance") and not family_member
    if not match and "国民年金保険料" in query and "控除" in query:
        return "social"
    # Keep original glossary matches, then normalize the Japanese program
    # name for English questions that quote it verbatim.
    if match == "social" and any(
        term == normalize(TERMS[match][lang]) for lang in LANGS
    ):
        return match
    # Preserve compound Japanese words for the full-text fallback.
    original_query = query
    query = query.replace("国民年金", "national pension")
    if excluded_plans and match == "social" and term.startswith("pension "):
        match = None
        competing_policy = False
    if asks_about_premium_deduction(
        query, direct_only=competing_policy, require_public=bool(excluded_plans)
    ):
        return "social"
    # When private plans are mentioned, require evidence beyond occupation.
    if excluded_plans and (not match or family_member):
        if re.search(r"\bstudents?\b", query) and re.search(
            r"\bdefer(?:ring|ral)? (?:my |the )?national pension\b", query
        ):
            return "student"
        return None
    if match:
        return match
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
        for w in re.findall(r"[a-z]{4,}|[一-龥ぁ-んァ-ン가-힣]{3,}", original_query)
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
