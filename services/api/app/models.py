import json
import re
import unicodedata
from datetime import date
from pathlib import Path
from typing import Annotated, Literal, get_args

import yaml
from pydantic import BaseModel, ConfigDict, Field, create_model, model_validator

DATA = Path(__file__).resolve().parents[3] / "data"
Language = Literal["zh-Hans", "ja", "ko", "en"]
LANGS = get_args(Language)
QUESTIONS = yaml.safe_load((DATA / "questions.yaml").read_text())
FIELDS = QUESTIONS["fields"]
TERMS = yaml.safe_load((DATA / "glossary.yaml").read_text())
SOURCES = json.loads((DATA / "sources.json").read_text())
POLICIES = {k: yaml.safe_load((DATA / f"policies/{k}.yaml").read_text()) for k in TERMS}


def sensitive(text: str):
    normalized = unicodedata.normalize("NFKC", text)
    return bool(
        re.search(
            r"\d{12}|[a-z]{2}\d{8}[a-z]{2}", re.sub(r"[-\sー]", "", normalized), re.I
        )
    )


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class ProfileBase(Strict):
    @model_validator(mode="after")
    def check_identifiers(self):
        if any(sensitive(v) for v in self.__dict__.values() if isinstance(v, str)):
            raise ValueError("identifier")
        return self


def maximum(name, q):
    if q["type"] == "yen":
        return 99999999999
    if q["type"] == "number":
        return {"rel_age": 125, "job_months": 24, "years": 125, "move_year": 2100}.get(
            name, 1200
        )
    return None


def field_type(name, q):
    match q["type"]:
        case "select":
            return Literal[tuple(q["options"])]
        case "bool":
            return bool
        case "number" | "yen":
            return Annotated[int, Field(ge=0, le=maximum(name, q))]
        case "month":
            return Annotated[str, Field(pattern=r"^(19|20)\d\d-(0[1-9]|1[0-2])$")]
        case "text":
            return Annotated[str, Field(min_length=1, max_length=40)]
        case _:
            raise ValueError(name)


RELATIVE_FIELDS = (
    "relation",
    "rel_age",
    "rel_country",
    "rel_income",
    "rel_business",
    "remit",
    "exception",
)
definitions = {key: (field_type(key, q) | None, None) for key, q in FIELDS.items()}
Dependent = create_model(
    "Dependent", __base__=ProfileBase, **{k: definitions[k] for k in RELATIVE_FIELDS}
)
Profile = create_model(
    "Profile",
    __base__=ProfileBase,
    dependents=(list[Dependent] | None, Field(default=None, max_length=20)),
    **definitions,
)


class Reason(BaseModel):
    code: str
    params: dict[str, str | bool | int]
    passed: bool


class Verdict(BaseModel):
    rule_id: str
    status: Literal["yes", "no", "unknown"]
    missing: list[str]
    reasons: list[Reason]
    sources: list[str]


class Source(BaseModel):
    id: str
    url: str
    fetched: date


class Policy(BaseModel):
    id: str
    category: str
    year: int
    original: str
    name: str
    summary: str
    steps: str
    deadline: str
    sources: list[Source]
    stale: bool


class Question(BaseModel):
    maximum: int | None
    label: str
    group: str
    type: str
    options: dict[str, str]


class Catalog(BaseModel):
    policies: list[Policy]
    fields: dict[str, Question]


class Request(Strict):
    lang: Language = "zh-Hans"
    profile: Profile = Field(default_factory=Profile)
    skipped: list[str] = Field(default_factory=list, max_length=len(FIELDS))


class Chat(Request):
    message: str = Field(default="", max_length=500)
    patch: Profile = Field(default_factory=Profile)
    field: str | None = None
    ai: bool = False
    budget: int = Field(default=3, ge=0, le=3)


class Result(BaseModel):
    profile: Profile
    verdicts: list[Verdict]
    questions: list[str]


class Turn(Result):
    text: str
    citations: list[str]
    focus: str | None = None
    suggestion: Profile | None = None
    lang: Language
    calls: int
