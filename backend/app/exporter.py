from app.schemas import AnalysisResponse


def export_markdown(analysis: AnalysisResponse) -> str:
    lines: list[str] = []
    lines.append(f"# {analysis.syllabus_title} — Note Alignment Report")
    lines.append("")
    exam_line = (
        f"- **Days Until Exam:** {analysis.days_until_exam} ({analysis.exam_mode} prep mode)\n"
        if analysis.days_until_exam is not None
        else ""
    )
    lines.append(
        f"- **Generated:** {analysis.created_at}\n"
        f"- **AI Engine:** `{analysis.provider}` (`{analysis.llm_model}` + `{analysis.embedding_model}`)\n"
        f"{exam_line}"
        f"- **Topics Analyzed:** {len(analysis.topics)}\n"
        f"- **Notes Compared:** {len(analysis.notes)}"
    )
    lines.append("")

    lines.append("## Study Recommendation")
    lines.append(f"**Primary Note:** `{analysis.study_recommendation.primary_note_name}`")
    lines.append("")
    lines.append(analysis.study_recommendation.summary)
    lines.append("")

    if analysis.study_recommendation.supplemental_picks:
        lines.append("### Where Other Notes Are Better")
        for pick in analysis.study_recommendation.supplemental_picks:
            lines.append(
                f"- **{pick.topic_title}**: Use `{pick.recommended_note_name}` "
                f"({pick.recommended_score:.0f}/100 vs {pick.primary_score:.0f}/100) — {pick.reason}"
            )
        lines.append("")

    lines.append("## Overall Note Rankings")
    lines.append("")
    lines.append("| Rank | Note | Overall Score | Coverage | Avg Topic Score | Topics Won | Missing Topics |")
    lines.append("|---:|---|---:|---:|---:|---:|---:|")
    for r in analysis.rankings:
        lines.append(
            f"| #{r.rank} | `{r.filename}` | **{r.overall_score:.1f}/100** | "
            f"{r.coverage_percent:.0f}% | {r.avg_topic_score:.1f} | {r.topics_won} | {r.topics_missing} |"
        )
    lines.append("")

    for r in analysis.rankings:
        lines.append(f"### #{r.rank}: {r.filename} ({r.overall_score:.1f}/100)")
        lines.append(r.summary)
        if r.strengths:
            lines.append("- **Strengths:** " + "; ".join(r.strengths))
        if r.missing_topics:
            lines.append("- **Missing / Weak Topics:** " + ", ".join(r.missing_topics))
        lines.append("")

    lines.append("## Topic-by-Topic Comparison (Which Note Is Better)")
    lines.append("")
    for tc in analysis.topic_comparisons:
        lines.append(f"### {tc.topic_id}: {tc.title} ({tc.unit})")
        if tc.subtopics:
            lines.append(f"- **Subtopics:** {', '.join(tc.subtopics)}")
        if tc.best_note_name:
            lines.append(f"- **Best Note:** `{tc.best_note_name}` — {tc.winner_reason}")
        lines.append("")
        for ev in tc.evaluations:
            pages = ", ".join(f"p.{p}" for p in ev.best_pages) if ev.best_pages else "N/A"
            lines.append(
                f"  - `{ev.filename}`: **{ev.score:.0f}/100** ({ev.coverage_status}, pages: {pages}) — "
                f"{ev.strengths or 'No relevant content found.'}"
            )
            if ev.gaps:
                lines.append(f"    - *Gaps:* {ev.gaps}")
        lines.append("")

    return "\n".join(lines)
