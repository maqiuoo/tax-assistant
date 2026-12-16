import pytest
import yaml

from services.api.app.kb import detail
from services.api.app.models import DATA, LANGS, Profile
from services.api.app.rules import evaluate


@pytest.mark.parametrize(
    "case", yaml.safe_load((DATA / "golden/profiles.yaml").read_text())
)
def test_golden(case):
    v = next(v for v in evaluate(Profile(**case["profile"])) if v.rule_id == case["id"])
    assert v.status == case["status"]
    assert bool(v.missing) == (v.status == "unknown")
    for lang in LANGS:
        p = detail(v.rule_id, lang)
        assert (
            p.original in p.name and p.sources and p.summary and p.steps and p.deadline
        )
        assert v.sources == [s.id for s in p.sources]
