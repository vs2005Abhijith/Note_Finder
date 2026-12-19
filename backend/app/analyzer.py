import asyncio
import json
import uuid
from datetime import datetime, timezone

from pydantic import BaseModel, Field

from app.free_ai import FreeAIClient
from app.retriever import (
    BM25Corpus,
    TextChunk,
    build_deterministic_topic_comparison,
    chunk_pages,
    tokenize,
)
from app.schemas import (
    AnalysisResponse,
    CoverageStatus,
    ExamPrepMode,
    ExtractedNoteInput,
    NoteMetadata,
    NoteRanking,
    NoteTopicEvaluation,
    StudyRecommendation,
    SupplementalPick,
    SyllabusTopic,
    TopicComparison,
)
from app.syllabus_parser import parse_syllabus


class _LLMNoteEval(BaseModel):
    note_id: str
    score: float = Field(..., ge=0, le=100)
    coverage_status: CoverageStatus
    covered_subtopics: list[str] = Field(default_factory=list)
    missing_subtopics: list[str] = Field(default_factory=list)
    best_pages: list[int] = Field(default_factory=list)
    strengths: str = ""
    gaps: str = ""


class _LLMTopicJudgmentItem(BaseModel):
    topic_id: str
    best_note_id: str | None = None
    winner_reason: str = ""
    evaluations: list[_LLMNoteEval] = Field(default_factory=list)


class _LLMBatchJudgment(BaseModel):
    topics: list[_LLMTopicJudgmentItem] = Field(default_factory=list)


class _LLMNoteSummaryItem(BaseModel):
    note_id: str
    summary: str
    strengths: list[str] = Field(default_factory=list)


class _LLMOverallSynthesis(BaseModel):
    note_summaries: list[_LLMNoteSummaryItem] = Field(default_factory=list)
    study_strategy_summary: str = ""


TOPIC_BATCH_SYSTEM_PROMPT = """You are an expert academic evaluator comparing multiple study/lecture notes against syllabus topics.

For each topic_id, you are given the expected subtopics and the highest-matching page excerpts retrieved from EVERY note (with [p.X] markers).
Evaluate EVERY note_id objectively on EVERY topic_id:

Scoring Rubric (0-100):
- 85-100 ("comprehensive"): Thoroughly covers the topic and nearly all subtopics with clear explanations, formulas, or examples.
- 55-84 ("partial"): Covers core ideas and several subtopics well, though some subtopics or depth are missing.
- 20-54 ("brief"): Mentions the topic superficially or touches only 1-2 subtopics.
- 0-19 ("missing"): Topic is absent or excerpts are unrelated.

Rules:
1. Return an entry in `topics` for EVERY topic_id given.
2. Within each topic, evaluate EVERY note_id provided.
3. Only cite pages and subtopics actually present in the provided excerpts.
4. `best_note_id`: pick the note_id that is best for studying that specific topic (or null if all score < 20).
5. `winner_reason`: concisely explain WHY that note is better for that topic compared to the alternatives.
"""


OVERALL_SYNTHESIS_SYSTEM_PROMPT = """You are an academic study advisor summarizing a multi-note syllabus alignment evaluation.
Given the quantitative rankings, topic-by-topic scores, and the student's days remaining until the exam (if provided), write:
1. A concise 2-sentence `summary` and 2-4 bullet `strengths` for each note.
2. A concise `study_strategy_summary` (2-3 sentences) advising the student which note to use as their primary resource given the time remaining until the exam, and how to combine supplemental notes where they win specific topics.
Be concrete, accurate to the numbers provided, and practical."""


def resolve_exam_mode(days_until_exam: int | None) -> ExamPrepMode:
    if days_until_exam is None:
        return "general"
    if days_until_exam <= 2:
        return "crunch"
    if days_until_exam <= 7:
        return "focused"
    if days_until_exam <= 21:
        return "standard"
    return "deep"


def _compute_rankings(
    notes: list[NoteMetadata],
    topics: list[SyllabusTopic],
    comparisons: list[TopicComparison],
    days_until_exam: int | None = None,
) -> list[NoteRanking]:
    exam_mode = resolve_exam_mode(days_until_exam)
    status_credit = {
        "comprehensive": 1.0,
        "partial": 0.65,
        "brief": 0.30,
        "missing": 0.0,
    }

    def topic_weight(w: int) -> float:
        if exam_mode == "crunch" and w >= 4:
            return w * 1.35
        return float(w)

    total_weight = sum(topic_weight(t.weight) for t in topics) or 1.0

    preliminary: list[NoteRanking] = []
    for meta in notes:
        weighted_score_sum = 0.0
        weighted_cov_sum = 0.0
        raw_scores: list[float] = []
        comp_cnt = part_cnt = brief_cnt = miss_cnt = won_cnt = 0
        missing_titles: list[str] = []

        for tc in comparisons:
            if tc.best_note_id == meta.note_id:
                won_cnt += 1
            ev = next((e for e in tc.evaluations if e.note_id == meta.note_id), None)
            w = topic_weight(tc.weight)
            if ev is None:
                miss_cnt += 1
                missing_titles.append(tc.title)
                raw_scores.append(0.0)
                continue

            raw_scores.append(ev.score)
            weighted_score_sum += ev.score * w
            weighted_cov_sum += status_credit.get(ev.coverage_status, 0.0) * w

            if ev.coverage_status == "comprehensive":
                comp_cnt += 1
            elif ev.coverage_status == "partial":
                part_cnt += 1
            elif ev.coverage_status == "brief":
                brief_cnt += 1
                missing_titles.append(tc.title)
            else:
                miss_cnt += 1
                missing_titles.append(tc.title)

        avg_topic_score = (sum(raw_scores) / len(raw_scores)) if raw_scores else 0.0
        weighted_avg = weighted_score_sum / total_weight
        coverage_pct = (weighted_cov_sum / total_weight) * 100.0

        est_hours = round(max(0.5, max(meta.page_count / 10.0, meta.word_count / 2500.0)), 1)

        time_fit: float | None = None
        if days_until_exam is not None:
            effective_days = max(1, days_until_exam)
            study_days_needed = est_hours / 5.0
            pace_ratio = study_days_needed / effective_days
            cov_gate = min(1.0, coverage_pct / 50.0)

            if exam_mode in ("crunch", "focused"):
                raw_fit = 100.0 if pace_ratio <= 0.85 else max(20.0, 100.0 - (pace_ratio - 0.85) * 45.0)
                time_fit = round(raw_fit * cov_gate, 1)
            elif exam_mode == "standard":
                raw_fit = max(55.0, 100.0 - max(0.0, pace_ratio - 1.15) * 25.0)
                time_fit = round(raw_fit * min(1.0, coverage_pct / 40.0), 1)
            else:
                time_fit = round(min(100.0, 65.0 + 0.35 * weighted_avg) * min(1.0, coverage_pct / 35.0), 1)

        if exam_mode == "crunch" and time_fit is not None:
            raw_overall = 0.40 * weighted_avg + 0.35 * coverage_pct + 0.25 * time_fit
        elif exam_mode == "focused" and time_fit is not None:
            raw_overall = 0.55 * weighted_avg + 0.30 * coverage_pct + 0.15 * time_fit
        elif exam_mode == "standard" and time_fit is not None:
            raw_overall = 0.70 * weighted_avg + 0.22 * coverage_pct + 0.08 * time_fit
        elif exam_mode == "deep":
            raw_overall = 0.80 * weighted_avg + 0.20 * coverage_pct
        else:
            raw_overall = 0.75 * weighted_avg + 0.25 * coverage_pct

        overall = round(min(100.0, max(0.0, raw_overall)), 1)

        preliminary.append(
            NoteRanking(
                rank=1,
                note_id=meta.note_id,
                filename=meta.filename,
                overall_score=overall,
                coverage_percent=round(coverage_pct, 1),
                avg_topic_score=round(avg_topic_score, 1),
                time_fit_score=time_fit,
                estimated_study_hours=est_hours,
                topics_comprehensive=comp_cnt,
                topics_partial=part_cnt,
                topics_brief=brief_cnt,
                topics_missing=miss_cnt,
                topics_won=won_cnt,
                missing_topics=missing_titles,
                page_count=meta.page_count,
                word_count=meta.word_count,
                ocr_pages_count=meta.ocr_pages_count,
            )
        )

    preliminary.sort(
        key=lambda r: (r.overall_score, r.coverage_percent, r.topics_won),
        reverse=True,
    )
    for idx, item in enumerate(preliminary, start=1):
        item.rank = idx

    return preliminary


def _build_supplemental_picks(
    rankings: list[NoteRanking],
    comparisons: list[TopicComparison],
    days_until_exam: int | None = None,
) -> list[SupplementalPick]:
    if len(rankings) < 2:
        return []

    primary = rankings[0]
    exam_mode = resolve_exam_mode(days_until_exam)
    picks_with_weight: list[tuple[int, SupplementalPick]] = []

    for tc in comparisons:
        if not tc.best_note_id or tc.best_note_id == primary.note_id:
            continue
        best_ev = next((e for e in tc.evaluations if e.note_id == tc.best_note_id), None)
        primary_ev = next((e for e in tc.evaluations if e.note_id == primary.note_id), None)
        if not best_ev or not primary_ev:
            continue

        diff = round(best_ev.score - primary_ev.score, 1)
        if best_ev.score >= 50.0 and diff >= 5.0:
            picks_with_weight.append(
                (
                    tc.weight,
                    SupplementalPick(
                        topic_id=tc.topic_id,
                        topic_title=tc.title,
                        recommended_note_id=best_ev.note_id,
                        recommended_note_name=best_ev.filename,
                        recommended_score=best_ev.score,
                        primary_score=primary_ev.score,
                        score_diff=diff,
                        reason=tc.winner_reason,
                    ),
                )
            )

    if exam_mode in ("crunch", "focused"):
        picks_with_weight.sort(key=lambda pair: (pair[0], pair[1].score_diff), reverse=True)
    else:
        picks_with_weight.sort(key=lambda pair: pair[1].score_diff, reverse=True)
    return [pair[1] for pair in picks_with_weight]


async def run_stateless_analysis(
    ai_client: FreeAIClient,
    notes_input: list[ExtractedNoteInput],
    syllabus_text: str = "",
    preparsed_topics: list[SyllabusTopic] | None = None,
    syllabus_title_override: str | None = None,
    days_until_exam: int | None = None,
) -> AnalysisResponse:
    if not notes_input:
        raise ValueError("Please upload at least one notes PDF.")

    # 1. Build note metadata, full text indices, and page chunks
    notes_meta: list[NoteMetadata] = []
    all_chunks: list[TextChunk] = []
    chunk_indices_by_note: dict[str, list[int]] = {}
    note_names: dict[str, str] = {}
    note_full_texts: dict[str, str] = {}
    note_token_sets: dict[str, set[str]] = {}

    for idx, n in enumerate(notes_input, start=1):
        note_id = f"N{idx}"
        joined = "\n\n".join(p.text for p in n.pages if p.text.strip())
        computed_words = n.word_count or len(joined.split())
        notes_meta.append(
            NoteMetadata(
                note_id=note_id,
                filename=n.filename,
                page_count=n.page_count,
                word_count=computed_words,
                file_size_bytes=n.file_size_bytes,
                ocr_pages_count=n.ocr_pages_count,
            )
        )
        note_names[note_id] = n.filename
        note_full_texts[note_id] = joined
        note_token_sets[note_id] = set(tokenize(joined))

        note_chunks = chunk_pages(n.pages, note_id=note_id, max_chars=1800, overlap_chars=120)
        start_idx = len(all_chunks)
        all_chunks.extend(note_chunks)
        chunk_indices_by_note[note_id] = list(range(start_idx, len(all_chunks)))

    if not all_chunks:
        raise ValueError("None of the uploaded note PDFs contained readable text.")

    # 2. Extract / validate syllabus topics
    if preparsed_topics:
        topics = [
            SyllabusTopic(
                id=t.id or f"T{i}",
                unit=t.unit or "Core Syllabus",
                title=t.title.strip(),
                subtopics=[s.strip() for s in t.subtopics if s.strip()],
                weight=max(1, min(5, int(t.weight))),
            )
            for i, t in enumerate(preparsed_topics, start=1)
            if t.title.strip()
        ]
        syllabus_title = (syllabus_title_override or "Course Syllabus").strip()
    else:
        if not syllabus_text.strip():
            raise ValueError("Please provide a syllabus PDF or paste syllabus text.")
        parsed_syl = await parse_syllabus(ai_client, syllabus_text)
        topics = parsed_syl.topics
        syllabus_title = (syllabus_title_override or parsed_syl.syllabus_title).strip()

    if not topics:
        raise ValueError("No syllabus topics found to evaluate against.")

    # 3. Fast in-memory BM25 retrieval per (topic, note)
    corpus = BM25Corpus(all_chunks)
    top_k = 2 if len(notes_meta) >= 4 else 3
    max_excerpt_chars = 850 if len(notes_meta) >= 4 else 1100

    top_chunks_by_topic: dict[str, dict[str, list[tuple[TextChunk, float]]]] = {}
    sim_by_topic: dict[str, dict[str, float]] = {}

    for topic in topics:
        query = f"{topic.unit} {topic.title} " + " ".join(topic.subtopics)
        top_chunks_by_topic[topic.id] = {}
        sim_by_topic[topic.id] = {}
        for meta in notes_meta:
            indices = chunk_indices_by_note.get(meta.note_id, [])
            scored = corpus.score_query_for_indices(query, indices)
            picked = [(all_chunks[i], s) for i, s in scored[:top_k]]
            top_chunks_by_topic[topic.id][meta.note_id] = picked
            top_sims = [s for _, s in picked]
            max_sim = top_sims[0] if top_sims else 0.0
            mean_top = (sum(top_sims) / len(top_sims)) if top_sims else 0.0
            sim_by_topic[topic.id][meta.note_id] = round(min(1.0, 0.65 * max_sim + 0.35 * mean_top), 4)

    # 4. Evaluate topics using batched Free AI calls (or deterministic fallback)
    deterministic_map: dict[str, TopicComparison] = {
        topic.id: build_deterministic_topic_comparison(
            topic=topic,
            note_names=note_names,
            note_full_texts=note_full_texts,
            note_token_sets=note_token_sets,
            top_chunks_by_note=top_chunks_by_topic[topic.id],
            sim_by_note=sim_by_topic[topic.id],
        )
        for topic in topics
    }

    llm_comparisons: dict[str, TopicComparison] = {}
    if ai_client.has_cloud_ai:
        batch_size = 5
        topic_batches = [topics[i : i + batch_size] for i in range(0, len(topics), batch_size)]
        semaphore = asyncio.Semaphore(3)

        async def eval_batch(batch: list[SyllabusTopic]) -> None:
            sections: list[str] = []
            for t in batch:
                sub_str = ", ".join(t.subtopics) if t.subtopics else "(evaluate general topic coverage)"
                note_blocks: list[str] = []
                for meta in notes_meta:
                    picked = top_chunks_by_topic[t.id].get(meta.note_id, [])
                    sim_val = sim_by_topic[t.id].get(meta.note_id, 0.0)
                    excerpts = []
                    for ch, s in sorted(picked, key=lambda pair: pair[0].page_start):
                        if s <= 0.02 and len(excerpts) >= 1:
                            continue
                        snip = ch.text[:max_excerpt_chars] + ("..." if len(ch.text) > max_excerpt_chars else "")
                        excerpts.append(f"[pages {ch.page_start}-{ch.page_end}, rel={s:.2f}]\n{snip}")
                    if not excerpts:
                        excerpts.append("[No matching excerpts]")
                    note_blocks.append(
                        f"  NOTE {meta.note_id} ({meta.filename}, sim={sim_val:.2f}):\n  "
                        + "\n  ".join(excerpts)
                    )
                sections.append(
                    f"=== TOPIC {t.id}: {t.title} (Unit: {t.unit}, Weight: {t.weight}/5) ===\n"
                    f"Expected subtopics: {sub_str}\n"
                    + "\n".join(note_blocks)
                )

            user_prompt = (
                f"NOTES COUNT: {len(notes_meta)} ({', '.join(f'{m.note_id}={m.filename}' for m in notes_meta)})\n\n"
                + "\n\n".join(sections)
            )
            async with semaphore:
                parsed = await ai_client.generate_json(
                    system_prompt=TOPIC_BATCH_SYSTEM_PROMPT,
                    user_prompt=user_prompt,
                    response_schema=_LLMBatchJudgment,
                    temperature=0.1,
                )
            if not parsed:
                return

            topic_map = {t.id: t for t in batch}
            meta_map = {m.note_id: m for m in notes_meta}
            for item in parsed.topics:
                t = topic_map.get(item.topic_id)
                if not t:
                    continue
                eval_by_id: dict[str, NoteTopicEvaluation] = {}
                for ev in item.evaluations:
                    meta = meta_map.get(ev.note_id)
                    if not meta:
                        continue
                    clean_pages = sorted({int(p) for p in ev.best_pages if 1 <= int(p) <= meta.page_count})[:5]
                    eval_by_id[ev.note_id] = NoteTopicEvaluation(
                        note_id=ev.note_id,
                        filename=meta.filename,
                        score=round(float(max(0.0, min(100.0, ev.score))), 1),
                        semantic_similarity=sim_by_topic[t.id].get(ev.note_id, 0.0),
                        coverage_status=ev.coverage_status,
                        covered_subtopics=ev.covered_subtopics,
                        missing_subtopics=ev.missing_subtopics,
                        best_pages=clean_pages,
                        strengths=ev.strengths.strip(),
                        gaps=ev.gaps.strip(),
                    )
                for meta in notes_meta:
                    if meta.note_id not in eval_by_id:
                        det_ev = next(
                            (e for e in deterministic_map[t.id].evaluations if e.note_id == meta.note_id),
                            None,
                        )
                        if det_ev:
                            eval_by_id[meta.note_id] = det_ev

                sorted_evals = sorted(
                    eval_by_id.values(),
                    key=lambda e: (e.score, e.semantic_similarity),
                    reverse=True,
                )
                best_id = sorted_evals[0].note_id if sorted_evals and sorted_evals[0].score >= 20.0 else None
                best_name = sorted_evals[0].filename if best_id else None
                runner_id = (
                    sorted_evals[1].note_id
                    if len(sorted_evals) > 1 and sorted_evals[1].score >= 20.0
                    else None
                )
                llm_comparisons[t.id] = TopicComparison(
                    topic_id=t.id,
                    unit=t.unit,
                    title=t.title,
                    subtopics=t.subtopics,
                    weight=t.weight,
                    best_note_id=best_id,
                    best_note_name=best_name,
                    runner_up_note_id=runner_id,
                    winner_reason=item.winner_reason.strip() or deterministic_map[t.id].winner_reason,
                    evaluations=sorted_evals,
                )

        await asyncio.gather(*(eval_batch(b) for b in topic_batches))

    comparisons = [llm_comparisons.get(t.id, deterministic_map[t.id]) for t in topics]

    # 5. Aggregate Rankings & Study Strategy
    exam_mode = resolve_exam_mode(days_until_exam)
    rankings = _compute_rankings(notes_meta, topics, comparisons, days_until_exam=days_until_exam)
    supplemental_picks = _build_supplemental_picks(rankings, comparisons, days_until_exam=days_until_exam)

    primary = rankings[0]
    timeline_phrase = (
        f"With {days_until_exam} day(s) left until your exam ({exam_mode} prep), "
        if days_until_exam is not None
        else ""
    )
    fallback_strategy = (
        f"{timeline_phrase}Use {primary.filename} as your primary study guide ({primary.overall_score:.1f}/100 overall alignment, "
        f"{primary.coverage_percent:.0f}% syllabus coverage, ~{primary.estimated_study_hours:.1f} hrs)."
    )
    if supplemental_picks:
        fallback_strategy += (
            f" Supplement {len(supplemental_picks)} topic(s) using the alternate note(s) highlighted below."
        )

    for r in rankings:
        r.summary = (
            f"Ranked #{r.rank} with {r.overall_score:.1f}/100 alignment, "
            f"{r.coverage_percent:.0f}% syllabus coverage, and {r.topics_comprehensive} comprehensive topic(s)."
        )
        if r.topics_won > 0:
            r.strengths = [
                f"Best note on {r.topics_won} syllabus topic(s)",
                f"{r.topics_comprehensive + r.topics_partial}/{len(topics)} topics covered",
            ]

    study_summary = fallback_strategy
    if ai_client.has_cloud_ai:
        ranking_brief = [
            {
                "rank": r.rank,
                "note_id": r.note_id,
                "filename": r.filename,
                "overall_score": r.overall_score,
                "coverage_percent": r.coverage_percent,
                "time_fit_score": r.time_fit_score,
                "estimated_study_hours": r.estimated_study_hours,
                "page_count": r.page_count,
                "topics_comprehensive": r.topics_comprehensive,
                "topics_partial": r.topics_partial,
                "topics_missing": r.topics_missing,
                "topics_won": r.topics_won,
                "missing_topics": r.missing_topics[:6],
            }
            for r in rankings
        ]
        supp_brief = [
            {
                "topic": p.topic_title,
                "better_note": p.recommended_note_name,
                "score": p.recommended_score,
                "primary_score": p.primary_score,
            }
            for p in supplemental_picks[:8]
        ]
        exam_context = (
            f"DAYS LEFT UNTIL EXAM: {days_until_exam} days (mode: {exam_mode})\n"
            if days_until_exam is not None
            else "EXAM TIMELINE: Not specified (general ranking)\n"
        )
        synth_prompt = (
            f"SYLLABUS: {syllabus_title} ({len(topics)} topics)\n"
            f"{exam_context}\n"
            f"NOTE RANKINGS:\n{json.dumps(ranking_brief, indent=2)}\n\n"
            f"TOPICS WHERE SECONDARY NOTES BEAT #1:\n{json.dumps(supp_brief, indent=2)}"
        )
        synthesis = await ai_client.generate_json(
            system_prompt=OVERALL_SYNTHESIS_SYSTEM_PROMPT,
            user_prompt=synth_prompt,
            response_schema=_LLMOverallSynthesis,
            temperature=0.2,
        )
        if synthesis:
            synth_map = {s.note_id: s for s in synthesis.note_summaries}
            for r in rankings:
                if r.note_id in synth_map:
                    if synth_map[r.note_id].summary.strip():
                        r.summary = synth_map[r.note_id].summary.strip()
                    if synth_map[r.note_id].strengths:
                        r.strengths = [st.strip() for st in synth_map[r.note_id].strengths if st.strip()]
            if synthesis.study_strategy_summary.strip():
                study_summary = synthesis.study_strategy_summary.strip()

    used_cloud = bool(llm_comparisons)
    return AnalysisResponse(
        analysis_id=uuid.uuid4().hex[:12],
        created_at=datetime.now(timezone.utc).isoformat(),
        provider=ai_client.active_provider if used_cloud else "built-in",
        llm_model=ai_client.active_model if used_cloud else "bm25-subtopic-ranker",
        embedding_model="bm25-lexical",
        syllabus_title=syllabus_title,
        days_until_exam=days_until_exam,
        exam_mode=exam_mode,
        topics=topics,
        notes=notes_meta,
        rankings=rankings,
        topic_comparisons=comparisons,
        study_recommendation=StudyRecommendation(
            primary_note_id=primary.note_id,
            primary_note_name=primary.filename,
            summary=study_summary,
            supplemental_picks=supplemental_picks,
        ),
    )
