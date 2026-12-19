import re
import unicodedata
from decimal import Decimal

from pydantic import ValidationError

from ..kb import detail, search
from ..llm import choose
from ..models import FIELDS, LANGS, Profile, Turn
from ..rules import assess


def tr(lang, *words):
    return words[LANGS.index(lang)]


def amount(raw):
    s = unicodedata.normalize("NFKC", raw).lower().strip()
    # Require explicit place units. Colloquial forms such as 四百五万 are ambiguous.
    digits = "一二三四五六七八九"
    if re.fullmatch(r"([一二三四五六七八九千百十]+)万(?:円|日元)?", s):
        match = re.fullmatch(
            r"(?:([一二三四五六七八九])千)?(?:([一二三四五六七八九])百)?(?:([一二三四五六七八九]?)十)?([一二三四五六七八九]?)",
            s.split("万")[0],
        )
        if not match:
            return None
        thousands, hundreds, tens, ones = match.groups()
        if (thousands or hundreds) and (
            tens == "" or (ones and not tens) or (thousands and tens and not hundreds)
        ):
            return None
        parts = [thousands, hundreds, "一" if tens == "" else tens, ones]
        return sum(
            (digits.index(part) + 1) * 10**power
            for part, power in zip(parts, [7, 6, 5, 4])
            if part
        )
    if "," in s and not re.fullmatch(
        r"[¥￥]?\d{1,3}(,\d{3})+(?:円|日元|엔|yen|jpy)?", s
    ):
        return None
    s = s.replace(",", "")
    m = re.fullmatch(
        r"[¥￥]?\s*(\d{1,11}(?:\.\d{1,6})?)\s*(万|만|千|million|m)?\s*(?:日元|円|엔|yen|jpy)?",
        s,
    )
    if not m:
        return None
    scale = {
        "万": 10000,
        "만": 10000,
        "千": 1000,
        "million": 1000000,
        "m": 1000000,
        None: 1,
    }
    n = Decimal(m[1]) * scale[m[2]]
    return int(n) if n == int(n) and n < 10**11 else None


# Only allowlisted matches can become proposed profile edits. Require confirmation even for exact matches.
PATTERNS = {
    "work": {
        "employee": "会社員|公司职员|上班族|employee|직장인",
        "student": "学生|student|학생",
        "jobless": "失业|失業|unemployed|실업",
    },
    "married": {
        True: r"已婚|結婚して(?:います|いる)|기혼|配偶(和|在|没有|无)|배우자가",
        False: r"未婚|独身|結婚して(?:いません|いない|ません|ない)|미혼",
    },
    "spouse_income": {
        0: "配偶(者)?(没有收入|无收入|の所得はゼロ)|spouse has no income|배우자 소득 없음"
    },
    "spouse_support": {
        True: "(?<!没)有汇款|送金しました|sent support|송금했",
        False: "没有汇款|未汇款",
    },
    "prefecture": {"東京都": "东京|東京|tokyo|도쿄", "大阪府": "大阪|osaka|오사카"},
}


# Match a direct answer, not a clause inside a question or a statement of doubt.
MARITAL_REPLY = re.compile(
    r"(?:(?P<prefix>yes|no)\b[,.!\s]+)?"
    r"(?:i(?:\s+am|['’]m)\s+)?"
    r"(?:(?P<affirmative>(?:legally\s+)?married)|unmarried|not\s+(?:legally\s+)?married|single)"
    r"[.!]*",
    re.I,
)


def marital_reply(message):
    # A second mention anywhere can qualify or correct a direct answer, even
    # when it is part of a longer sentence such as "I got married last month".
    # Exclude "a single <noun>" when checking for conflicting statuses.
    context = re.sub(r"\ba\s+single(?=\s+\w)", "", message, flags=re.I)
    mentions = re.findall(
        r"\b(?:single|(?:un|re)?married|marriage|divorced?|widow(?:ed|er)?|separated)\b",
        context,
        re.I,
    )
    if len(mentions) != 1:
        return None
    clauses = re.split(r"[.!;]+|,\s*(?=my\b)|,?\s+and\s+", message, flags=re.I)
    for clause in clauses:
        reply = MARITAL_REPLY.fullmatch(clause.strip())
        if not reply:
            continue
        married = bool(reply["affirmative"])
        prefix = reply["prefix"]
        if not prefix or (prefix.lower() == "yes") == married:
            return married
    return None


def candidates(message, field):
    values = {}
    for key, patterns in PATTERNS.items():
        hits = [v for v, p in patterns.items() if re.search(p, message, re.I)]
        if len(hits) == 1:
            values[key] = hits[0]
    married = marital_reply(message)
    if married is not None:
        values["married"] = married
    if field in FIELDS and FIELDS[field]["type"] in ("number", "yen"):
        value = amount(message)
        if value is not None:
            values[field] = value
    if field in FIELDS and FIELDS[field]["type"] == "bool":
        if message.lower() in ("yes", "是", "はい", "예"):
            values[field] = True
        if message.lower() in ("no", "否", "いいえ", "아니요"):
            values[field] = False
    try:
        return Profile(**values) if values else None
    except ValidationError:
        return None


async def respond(req):
    message = unicodedata.normalize("NFKC", req.message).strip()
    lang = (
        "ko"
        if re.search("[가-힣]", message)
        else "ja"
        if re.search("[ぁ-んァ-ン]", message)
        else req.lang
    )
    profile = req.profile.model_copy(
        update={key: getattr(req.patch, key) for key in req.patch.model_fields_set}
    )
    focus = search(message) if message else None
    suggestion = candidates(message, req.field) if message else None
    # An unsupported question should still receive the verification fallback.
    # A mention of the user's occupation in it isn't a request to save it.
    question = re.search(
        r"\?|(?:^|[.,!;]\s*)(?:how|what|can|could|does|is|are|where|when|why|should)\b"
        r"|(?:^|[.!;]\s*)do\b|,\s*do\s+(?:i|we|you|they|my|our|the|these|those)\b"
        r"|如何|怎么|吗|(?:(?:です|ます|でしょう)か(?:ね+|な)?|나요)(?=$|[\s。.!、])",
        message,
        re.I,
    )
    if suggestion and (question or (focus and suggestion.model_fields_set == {"work"})):
        suggestion = None
    if suggestion:
        focus = None
    result = assess(profile, req.skipped)
    calls = 0
    citations = []
    if suggestion:
        text = tr(
            lang,
            "请确认以下信息后再写入档案。",
            "次の内容を確認してください。",
            "아래 내용을 확인해 주세요.",
            "Confirm these details before saving.",
        )
        if req.ai and len(suggestion.model_fields_set) > 1:
            labels = sorted(suggestion.model_fields_set - {"prefecture"})
            if len(labels) > 1:
                first, calls = await choose(
                    "extract",
                    lang,
                    labels,
                    {"question": req.field if req.field in FIELDS else None},
                    req.budget,
                )
                if first:
                    # Prioritize the selected question without dropping other confirmed fields.
                    result.questions = list(dict.fromkeys([first, *result.questions]))[
                        :3
                    ]
    elif focus:
        policy = detail(focus, lang)
        verdict = next(v for v in result.verdicts if v.rule_id == focus)
        citations = verdict.sources
        section = (
            "steps"
            if re.search("材料|申請|手续|办理|步骤|how|apply|신청", message, re.I)
            else "summary"
        )
        if req.ai:
            selected, calls = await choose(
                "explain",
                lang,
                ["steps", "summary"],
                {
                    "policy": focus,
                    "intent": section,
                    "status": verdict.status,
                    "reasons": [r.code for r in verdict.reasons],
                },
                req.budget,
            )
            section = selected or section
        text = f"{policy.name} · {policy.year}\n{getattr(policy, section)} [{', '.join(citations)}]"
        result.questions = list(
            dict.fromkeys(
                [
                    k
                    for k in verdict.missing
                    if k in FIELDS
                    and k not in req.skipped
                    and getattr(profile, k) is None
                ]
                + result.questions
            )
        )[:3]
    elif message:
        text = tr(
            lang,
            "信息不够明确，暂时无法确认。请用制度名提问或选择下方选项。",
            "確認できません。制度名か下の選択肢をお使いください。",
            "확인할 수 없습니다. 제도명이나 아래 선택지를 사용하세요.",
            "I can’t verify this. Try a policy name or use the options below.",
        )
    elif not result.questions:
        text = tr(
            lang,
            "已完成本轮自查，可以查看结果。",
            "確認が終わりました。結果をご覧ください。",
            "확인이 끝났습니다. 결과를 확인하세요.",
            "Your check is ready. View the results.",
        )
    else:
        text = tr(
            lang,
            "随时可以查看结果，也可以跳过不确定的问题。",
            "いつでも結果を確認でき、質問をスキップできます。",
            "언제든 결과를 확인하거나 질문을 건너뛸 수 있습니다.",
            "View results anytime or skip questions you’re unsure about.",
        )
    return Turn(
        **result.model_dump(),
        text=text,
        citations=citations,
        focus=focus,
        suggestion=suggestion,
        lang=lang,
        calls=calls,
    )
