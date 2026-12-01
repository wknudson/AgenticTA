import json
from types import SimpleNamespace

import langsmith
import pytest

from app.agents.misconceptions import pipeline

QUESTIONS = [{"id": 1, "text": "First concept?"}, {"id": 2, "text": "Same concept?"},
             {"id": 3, "text": "Different concept?"}]


@pytest.mark.parametrize("assignments", [
    {"1": 1, "2": 1},  # Missing question.
    {"1": 1, "2": 1, "3": 999},  # Invented reference.
    {"1": 1, "2": 1, "3": 3, "4": 3},  # Invented question.
    {"1": True, "2": 1, "3": 3},  # Boolean must not coerce to an ID.
])
def test_invalid_assignments_fail_before_recommendations(monkeypatch, assignments):
    calls = []
    class Model:
        def invoke(self, messages):
            calls.append(messages)
            return SimpleNamespace(content=json.dumps({"assignments": assignments}))
    monkeypatch.setattr(pipeline, "get_model", lambda *args, **kwargs: Model())
    with pytest.raises(ValueError, match="No insights were saved"):
        pipeline.cluster(QUESTIONS)
    assert len(calls) == 2


def test_repairs_partition_and_isolates_each_recommendation(monkeypatch):
    calls, options = [], []
    class Model:
        def invoke(self, messages):
            assert langsmith.get_tracing_context()["enabled"] is False
            calls.append(messages)
            if len(calls) < 3:
                assignments = {"1": 1} if len(calls) == 1 else {"1": 1, "2": 1, "3": 3}
                return SimpleNamespace(content=json.dumps({"assignments": assignments}))
            return SimpleNamespace(content=json.dumps({"topic": "Concept", "explanation": "Review it.",
                "material_update": "Add a worked example.", "reteaching_activity": "Try guided practice."}))
    def model(*args, **kwargs):
        options.append(kwargs)
        return Model()
    monkeypatch.setattr(pipeline, "get_model", model)
    groups = pipeline.cluster(QUESTIONS)
    assert [g["question_ids"] for g in groups] == [[1, 2], [3]]
    assert json.loads(calls[2][1][1])["questions"] == QUESTIONS[:2]
    assert json.loads(calls[3][1][1])["questions"] == QUESTIONS[2:]
    assert set(options[0]["format"]["properties"]["assignments"]["required"]) == {"1", "2", "3"}


def test_simple_greetings_are_excluded_without_discarding_learning_questions(monkeypatch):
    monkeypatch.setattr(pipeline, "get_model", lambda *args, **kwargs: pytest.fail("A greeting needs no model call"))
    for greeting in ["Hello!", "Hello, good morning!", "Thank you."]:
        assert pipeline.cluster([{"id": 1, "text": greeting}]) == []
    for question in ["Hello! What is mitosis?", "Why is saying hello polite?", "How does photosynthesis work?"]:
        assert not pipeline.SOCIAL_ONLY.fullmatch(question)
