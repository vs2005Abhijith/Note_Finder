import asyncio

from fastapi.testclient import TestClient

from app.analyzer import _build_supplemental_picks, _compute_rankings, run_stateless_analysis
from app.exporter import export_markdown
from app.free_ai import FreeAIClient
from app.main import app
from app.retriever import BM25Corpus, chunk_pages
from app.schemas import (
    ExtractedNoteInput,
    ExtractedPageInput,
    NoteMetadata,
    NoteTopicEvaluation,
    ParsedSyllabus,
    SyllabusTopic,
    TopicComparison,
)
from app.syllabus_parser import parse_syllabus_heuristic


def test_chunking_and_bm25_retrieval():
    pages = [
        ExtractedPageInput(
            page_number=1,
            text="CPU Scheduling: FCFS and Round Robin scheduling algorithms with Gantt charts.",
        ),
        ExtractedPageInput(
            page_number=2,
            text="Deadlocks: Coffman conditions and Banker's algorithm for deadlock avoidance.",
        ),
    ]
    chunks = chunk_pages(pages, note_id="N1", max_chars=90, overlap_chars=15)
    assert len(chunks) >= 2

    corpus = BM25Corpus(chunks)
    scored = corpus.score_query_for_indices("Banker algorithm deadlock", list(range(len(chunks))))
    assert scored[0][1] > 0.2
    assert chunks[scored[0][0]].page_end == 2
    assert "Banker" in chunks[scored[0][0]].text


def test_heuristic_syllabus_parser():
    raw = """Design and Analysis of Algorithms
Unit 1: Asymptotic Analysis
- Asymptotic Notations: Big-O, Omega, Theta
- Recurrence Equations: Master's theorem, Substitution method
Unit 2: Balanced Trees
- AVL Trees: Insertion, Deletion, Tree rotations
"""
    parsed = parse_syllabus_heuristic(raw)
    assert "Algorithms" in parsed.syllabus_title
    assert len(parsed.topics) == 3
    assert "Big-O" in parsed.topics[0].subtopics


def test_zero_key_built_in_ranking_pipeline():
    ai_client = FreeAIClient(endpoints=[])
    assert not ai_client.has_cloud_ai

    notes = [
        ExtractedNoteInput(
            filename="Full_OS_Notes.pdf",
            page_count=2,
            word_count=45,
            pages=[
                ExtractedPageInput(
                    page_number=1,
                    text="CPU Scheduling covers FCFS, SJF, and Round Robin with time quantum examples.",
                ),
                ExtractedPageInput(
                    page_number=2,
                    text="Deadlocks: Coffman conditions, Resource allocation graph, and Banker's algorithm.",
                ),
            ],
        ),
        ExtractedNoteInput(
            filename="Short_Summary.pdf",
            page_count=1,
            word_count=15,
            pages=[
                ExtractedPageInput(
                    page_number=1,
                    text="Deadlocks: Banker's algorithm step by step safety check and Coffman conditions.",
                ),
            ],
        ),
    ]

    result = asyncio.run(
        run_stateless_analysis(
            ai_client=ai_client,
            notes_input=notes,
            syllabus_text="Operating Systems\nUnit 1\n- CPU Scheduling: FCFS, Round Robin, SJF\n- Deadlocks: Coffman conditions, Banker's algorithm",
            days_until_exam=7,
        )
    )
    assert result.provider == "built-in"
    assert len(result.rankings) == 2
    assert result.rankings[0].filename == "Full_OS_Notes.pdf"
    assert result.rankings[0].overall_score > result.rankings[1].overall_score

    md = export_markdown(result)
    assert "Operating Systems" in md
    assert "Full_OS_Notes.pdf" in md


def test_days_until_exam_shifts_ranking():
    notes = [
        NoteMetadata(note_id="N1", filename="Massive_Textbook.pdf", page_count=400, word_count=100000, file_size_bytes=5000000),
        NoteMetadata(note_id="N2", filename="Concise_Revision.pdf", page_count=25, word_count=6000, file_size_bytes=200000),
    ]
    topics = [
        SyllabusTopic(id="T1", unit="U1", title="Topic One", subtopics=["A", "B"], weight=4),
    ]
    comparisons = [
        TopicComparison(
            topic_id="T1",
            unit="U1",
            title="Topic One",
            subtopics=["A", "B"],
            weight=4,
            best_note_id="N1",
            best_note_name="Massive_Textbook.pdf",
            runner_up_note_id="N2",
            winner_reason="Textbook has slightly more detail.",
            evaluations=[
                NoteTopicEvaluation(
                    note_id="N1",
                    filename="Massive_Textbook.pdf",
                    score=88.0,
                    semantic_similarity=0.85,
                    coverage_status="comprehensive",
                    best_pages=[10],
                ),
                NoteTopicEvaluation(
                    note_id="N2",
                    filename="Concise_Revision.pdf",
                    score=82.0,
                    semantic_similarity=0.82,
                    coverage_status="comprehensive",
                    best_pages=[3],
                ),
            ],
        )
    ]

    deep_rankings = _compute_rankings(notes, topics, comparisons, days_until_exam=30)
    assert deep_rankings[0].note_id == "N1"

    crunch_rankings = _compute_rankings(notes, topics, comparisons, days_until_exam=1)
    assert crunch_rankings[0].note_id == "N2"
    assert crunch_rankings[0].time_fit_score > crunch_rankings[1].time_fit_score


def test_stateless_api_endpoints_with_mock_cloud_ai(monkeypatch):
    class FakeCloudAI:
        has_cloud_ai = True
        active_provider = "openrouter"
        active_model = "meta-llama/llama-3.3-70b-instruct:free"

        async def generate_json(self, system_prompt, user_prompt, response_schema, temperature=0.1):
            name = response_schema.__name__
            if name == "ParsedSyllabus":
                return ParsedSyllabus(
                    syllabus_title="Algorithms",
                    topics=[
                        SyllabusTopic(id="T1", unit="Unit 1", title="Sorting", subtopics=["Quicksort", "Mergesort"], weight=4),
                    ],
                )
            if name == "_LLMBatchJudgment":
                return response_schema.model_validate({
                    "topics": [
                        {
                            "topic_id": "T1",
                            "best_note_id": "N1",
                            "winner_reason": "Note 1 covers both Quicksort and Mergesort cleanly.",
                            "evaluations": [
                                {
                                    "note_id": "N1",
                                    "score": 92.0,
                                    "coverage_status": "comprehensive",
                                    "covered_subtopics": ["Quicksort", "Mergesort"],
                                    "missing_subtopics": [],
                                    "best_pages": [1],
                                    "strengths": "Covers both algorithms.",
                                    "gaps": "",
                                },
                                {
                                    "note_id": "N2",
                                    "score": 50.0,
                                    "coverage_status": "partial",
                                    "covered_subtopics": ["Quicksort"],
                                    "missing_subtopics": ["Mergesort"],
                                    "best_pages": [1],
                                    "strengths": "Covers Quicksort.",
                                    "gaps": "Missing Mergesort.",
                                },
                            ],
                        }
                    ]
                })
            return response_schema.model_validate({
                "note_summaries": [
                    {"note_id": "N1", "summary": "Complete guide.", "strengths": ["Both algorithms"]},
                    {"note_id": "N2", "summary": "Partial notes.", "strengths": ["Quicksort"]},
                ],
                "study_strategy_summary": "Use N1 for crunch prep.",
            })

    monkeypatch.setattr("app.main.FreeAIClient", lambda: FakeCloudAI())

    with TestClient(app) as client:
        cfg = client.get("/api/config")
        assert cfg.status_code == 200
        assert cfg.json()["requires_user_key"] is False
        assert cfg.json()["ai_mode"] == "cloud_free"

        parse_res = client.post("/api/syllabus/parse", json={"syllabus_text": "Algorithms\n- Sorting: Quicksort, Mergesort"})
        assert parse_res.status_code == 200
        assert parse_res.json()["syllabus_title"] == "Algorithms"

        analyze_res = client.post(
            "/api/analyze",
            json={
                "syllabus_text": "Algorithms\n- Sorting: Quicksort, Mergesort",
                "days_until_exam": 2,
                "notes": [
                    {
                        "filename": "algo_full.pdf",
                        "page_count": 1,
                        "word_count": 20,
                        "pages": [{"page_number": 1, "text": "Quicksort and Mergesort complexity analysis."}],
                    },
                    {
                        "filename": "algo_short.pdf",
                        "page_count": 1,
                        "word_count": 10,
                        "pages": [{"page_number": 1, "text": "Quicksort pivot selection."}],
                    },
                ],
            },
        )
        assert analyze_res.status_code == 200
        body = analyze_res.json()
        assert body["provider"] == "openrouter"
        assert body["exam_mode"] == "crunch"
        assert body["rankings"][0]["filename"] == "algo_full.pdf"

        exp_res = client.post("/api/export", json=body)
        assert exp_res.status_code == 200
        assert "Algorithms" in exp_res.text
