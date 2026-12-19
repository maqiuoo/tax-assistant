from collections import Counter
from dataclasses import dataclass

from ..models import FIELDS, POLICIES, Profile, Reason, Result, Verdict


@dataclass
class Check:
    passed: bool | None
    missing: list[str]
    reasons: list[Reason]


def combine(*items, any_of=False):
    # A failed AND or successful OR is conclusive even with missing inputs.
    decisive = [item for item in items if item.passed is any_of]
    selected = decisive or items
    missing = list(dict.fromkeys(k for item in selected for k in item.missing))
    return Check(
        None if missing else bool(decisive) == any_of,
        missing,
        [r for item in selected for r in item.reasons],
    )


def either(*items):
    return combine(*items, any_of=True)


class Rules2026:
    def __init__(self, p):
        self.p = p

    def check(self, key, op="=", expected=True):
        value = getattr(self.p, key)
        if value is None:
            return Check(None, [key], [])
        match op:
            case "=":
                passed = value == expected
            case "≠":
                passed = value != expected
            case "≤":
                passed = value <= expected
            case "≥":
                passed = value >= expected
            case ">":
                passed = value > expected
            case "<":
                passed = value < expected
            case _:
                raise ValueError(op)
        reason = Reason(
            code=key,
            params={"value": value, "op": op, "expected": expected},
            passed=passed,
        )
        return Check(passed, [], [reason])

    def resident(self):
        return either(self.check("domicile"), self.check("continuous"))

    def basic(self):
        return self.check("income", "≤", 25000000)

    def spouse_common(self):
        c = self.check
        return combine(
            self.resident(),
            c("income", "≤", 10000000),
            c("married"),
            c("shared"),
            c("spouse_business", "=", False),
            either(
                c("spouse_country", "=", "japan"),
                combine(c("spouse_country", "=", "abroad"), c("spouse_support")),
            ),
        )

    def spouse(self):
        return combine(self.spouse_common(), self.check("spouse_income", "≤", 620000))

    def special(self):
        c = self.check
        return combine(
            self.spouse_common(),
            c("mutual", "=", False),
            c("spouse_income", ">", 620000),
            c("spouse_income", "≤", 1330000),
        )

    def relative_check(self):
        c = self.check
        overseas = combine(
            c("rel_country", "=", "abroad"),
            c("remit", ">", 0),
            either(
                c("rel_age", "<", 30),
                c("rel_age", "≥", 70),
                c("remit", "≥", 380000),
                c("exception"),
            ),
        )
        return combine(
            c("rel_age", "≥", 16),
            c("rel_income", "≤", 620000),
            c("rel_business", "=", False),
            either(c("rel_country", "=", "japan"), overseas),
        )

    def dependent(self):
        candidates = [self.relative_check()]
        for index, relative in enumerate(self.p.dependents or [], start=1):
            check = Rules2026(relative).relative_check()
            check.missing = [f"dependents.{index - 1}.{key}" for key in check.missing]
            for reason in check.reasons:
                reason.params["person"] = index + 1
            candidates.append(check)
        return combine(self.resident(), self.check("relative"), either(*candidates))

    def medical(self):
        if self.p.aggregate is not None:
            test = self.check("medical", ">", min(100000, self.p.aggregate // 20))
        elif self.p.medical is None or 0 < self.p.medical <= 100000:
            test = Check(
                None,
                [k for k in ("medical", "aggregate") if getattr(self.p, k) is None],
                [],
            )
        else:
            test = self.check("medical", ">", 100000)
        return combine(self.resident(), test)

    def donation(self):
        return combine(self.resident(), self.check("donations", ">", 2000))

    def social(self):
        return combine(self.resident(), self.check("social_paid"))

    def child(self):
        return combine(self.check("children"), self.check("child_local"))

    def birth(self):
        return combine(
            self.check("delivery"),
            self.check("birth_insured"),
            self.check("birth_window"),
        )

    def insurance(self):
        c = self.check
        return combine(
            c("domicile"),
            c("excluded", "=", False),
            either(c("insurance", "=", "national"), c("insurance", "=", "none")),
        )

    def job(self):
        c = self.check
        # The exception answer already confirms six insured months in the last year.
        # A known two-year total below six rules out both routes.
        if self.p.job_months is not None and self.p.job_months < 6:
            return combine(c("seeking"), c("job_months", "≥", 6))
        return combine(
            c("seeking"), either(c("job_months", "≥", 12), c("job_exception"))
        )

    def student(self):
        c = self.check
        if self.p.allowances is None and (self.p.prior or 0) > 1280000:
            return combine(c("student"), Check(None, ["allowances"], []))
        return combine(
            c("student"), c("prior", "≤", 1280000 + (self.p.allowances or 0))
        )

    def pension(self):
        c = self.check
        foreign = c("visa", "≠", "citizen")
        return combine(
            foreign,
            c("enrolled", "=", False),
            c("pension_months", "≥", 6),
            c("qualifies", "=", False),
            c("entitled", "=", False),
            c("domicile", "=", False),
            c("window"),
        )

    def agreement(self):
        return self.check("partner", "≠", "none")

    def education(self):
        return combine(self.check("college"), self.check("education_ok"))


def evaluate(profile: Profile):
    rules = Rules2026(profile)
    results = []
    for key, policy in POLICIES.items():
        if policy["year"] != 2026:
            raise ValueError(key)
        check = getattr(rules, key)()
        status = "unknown" if check.passed is None else "yes" if check.passed else "no"
        results.append(
            Verdict(
                rule_id=key,
                status=status,
                missing=check.missing,
                reasons=check.reasons,
                sources=[f"{s}-2026" for s in policy["sources"]],
            )
        )
    return results


def assess(profile, skipped):
    verdicts = evaluate(profile)
    frequency = Counter(k for v in verdicts for k in v.missing)
    ranked = ["domicile", "work", "married", "income_band", "visa"] + [
        k for k, _ in frequency.most_common()
    ]
    questions = [
        k
        for k in dict.fromkeys(ranked)
        if k in FIELDS and k not in skipped and getattr(profile, k) is None
    ]
    return Result(profile=profile, verdicts=verdicts, questions=questions[:3])
