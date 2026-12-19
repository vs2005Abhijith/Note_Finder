import math
import re
from collections import Counter
from dataclasses import dataclass

from app.schemas import ExtractedPageInput, NoteTopicEvaluation, SyllabusTopic, TopicComparison

_STOPWORDS = frozenset({
    "a", "an", "the", "and", "or", "of", "in", "on", "to", "for", "with", "by", "from",
    "is", "are", "was", "were", "be", "been", "being", "as", "at", "that", "this", "it",
    "its", "into", "their", "they", "them", "can", "will", "which", "who", "what", "how",
    "when", "where", "why", "also", "such", "more", "most", "other", "some", "any", "all",
    "each", "about", "between", "through", "over", "under", "using", "used", "use", "based",
})


@dataclass
class TextChunk:
    note_id: str
    chunk_index: int
    page_start: int
    page_end: int
    text: str


def tokenize(text: str) -> list[str]:
    raw = re.findall(r"[a-z0-9][a-z0-9\-\+\*\/]*", text.lower())
    tokens: list[str] = []
    for tok in raw:
        tok = tok.strip("-/")
        if len(tok) < 2 or tok in _STOPWORDS:
            continue
        # Light suffix normalization
        if len(tok) > 5 and tok.endswith("ies"):
            tok = tok[:-3] + "y"
        elif len(tok) > 4 and tok.endswith("ing"):
            tok = tok[:-3]
        elif len(tok) > 4 and tok.endswith("s") and not tok.endswith("ss"):
            tok = tok[:-1]
        tokens.append(tok)
    return tokens


def chunk_pages(
    pages: list[ExtractedPageInput],
    note_id: str,
    max_chars: int = 1800,
    overlap_chars: int = 120,
) -> list[TextChunk]:
    """Split extracted page texts into overlapping chunks while preserving exact page numbers."""
    chunks: list[TextChunk] = []
    current_parts: list[str] = []
    current_len = 0
    chunk_page_start: int | None = None
    chunk_page_end: int = 1

    def flush_chunk():
        nonlocal current_parts, current_len, chunk_page_start
        combined = "\n".join(current_parts).strip()
        if combined and chunk_page_start is not None:
            chunks.append(
                TextChunk(
                    note_id=note_id,
                    chunk_index=len(chunks),
                    page_start=chunk_page_start,
                    page_end=chunk_page_end,
                    text=combined,
                )
            )
        if overlap_chars > 0 and combined:
            tail = combined[-overlap_chars:]
            current_parts = [tail]
            current_len = len(tail)
            chunk_page_start = chunk_page_end
        else:
            current_parts = []
            current_len = 0
            chunk_page_start = None

    for page in pages:
        cleaned = re.sub(r"[ \t]+", " ", page.text.replace("\x00", "")).strip()
        if not cleaned:
            continue

        paragraphs = [p.strip() for p in re.split(r"\n{2,}", cleaned) if p.strip()]
        if not paragraphs:
            paragraphs = [cleaned]

        for para in paragraphs:
            if len(para) > max_chars:
                start = 0
                while start < len(para):
                    piece = para[start : start + max_chars]
                    if chunk_page_start is None:
                        chunk_page_start = page.page_number
                    chunk_page_end = page.page_number
                    if current_len + len(piece) > max_chars and current_parts:
                        flush_chunk()
                        chunk_page_start = page.page_number
                        chunk_page_end = page.page_number
                    current_parts.append(f"[p.{page.page_number}] {piece}")
                    current_len += len(piece)
                    start += max(1, max_chars - overlap_chars)
                continue

            tagged = f"[p.{page.page_number}] {para}"
            if current_len + len(tagged) > max_chars and current_parts:
                flush_chunk()

            if chunk_page_start is None:
                chunk_page_start = page.page_number
            chunk_page_end = page.page_number
            current_parts.append(tagged)
            current_len += len(tagged)

    if current_parts and chunk_page_start is not None:
        combined = "\n".join(current_parts).strip()
        if combined:
            chunks.append(
                TextChunk(
                    note_id=note_id,
                    chunk_index=len(chunks),
                    page_start=chunk_page_start,
                    page_end=chunk_page_end,
                    text=combined,
                )
            )

    return chunks


class BM25Corpus:
    """Fast pure-Python BM25 retriever across all note chunks."""

    def __init__(self, chunks: list[TextChunk], k1: float = 1.5, b: float = 0.75):
        self.chunks = chunks
        self.k1 = k1
        self.b = b
        self.doc_tokens: list[list[str]] = [tokenize(c.text) for c in chunks]
        self.doc_tfs: list[Counter[str]] = [Counter(toks) for toks in self.doc_tokens]
        self.doc_lens: list[int] = [len(toks) for toks in self.doc_tokens]
        self.avg_len = (sum(self.doc_lens) / len(self.doc_lens)) if self.doc_lens else 1.0
        self.df: Counter[str] = Counter()
        for tf in self.doc_tfs:
            for term in tf:
                self.df[term] += 1
        self.num_docs = len(chunks)

    def score_query_for_indices(self, query_text: str, indices: list[int]) -> list[tuple[int, float]]:
        q_tokens = tokenize(query_text)
        if not q_tokens or not indices or self.num_docs == 0:
            return [(idx, 0.0) for idx in indices]

        q_unique = list(dict.fromkeys(q_tokens))
        max_possible = 0.0
        idfs: dict[str, float] = {}
        for term in q_unique:
            df_val = self.df.get(term, 0)
            idf = math.log(1.0 + (self.num_docs - df_val + 0.5) / (df_val + 0.5))
            idfs[term] = idf
            max_possible += idf * (self.k1 + 1.0)

        max_possible = max(max_possible, 1e-6)
        scored: list[tuple[int, float]] = []
        for idx in indices:
            tf = self.doc_tfs[idx]
            dl = self.doc_lens[idx]
            raw_score = 0.0
            for term in q_unique:
                f = tf.get(term, 0)
                if f == 0:
                    continue
                denom = f + self.k1 * (1.0 - self.b + self.b * (dl / self.avg_len))
                raw_score += idfs[term] * (f * (self.k1 + 1.0)) / max(denom, 1e-6)
            # Normalize softly into [0, 1]
            norm_score = min(1.0, raw_score / (max_possible * 0.55))
            scored.append((idx, round(norm_score, 4)))

        scored.sort(key=lambda pair: pair[1], reverse=True)
        return scored


def _subtopic_matches(subtopic: str, full_text_lower: str, note_tokens: set[str]) -> bool:
    sub_low = subtopic.lower().strip()
    if not sub_low:
        return False
    if len(sub_low) >= 3 and sub_low in full_text_lower:
        return True
    sub_toks = tokenize(sub_low)
    if not sub_toks:
        return False
    hits = sum(1 for t in sub_toks if t in note_tokens)
    return hits / len(sub_toks) >= 0.65


def build_deterministic_topic_comparison(
    topic: SyllabusTopic,
    note_names: dict[str, str],
    note_full_texts: dict[str, str],
    note_token_sets: dict[str, set[str]],
    top_chunks_by_note: dict[str, list[tuple[TextChunk, float]]],
    sim_by_note: dict[str, float],
) -> TopicComparison:
    """Zero-key local scoring fallback when no cloud LLM is available."""
    evaluations: list[NoteTopicEvaluation] = []

    for note_id, filename in note_names.items():
        full_low = note_full_texts.get(note_id, "").lower()
        tok_set = note_token_sets.get(note_id, set())
        sim = sim_by_note.get(note_id, 0.0)
        top_chunks = top_chunks_by_note.get(note_id, [])

        covered: list[str] = []
        missing: list[str] = []
        for sub in topic.subtopics:
            if _subtopic_matches(sub, full_low, tok_set):
                covered.append(sub)
            else:
                missing.append(sub)

        if topic.subtopics:
            sub_ratio = len(covered) / len(topic.subtopics)
        else:
            title_toks = tokenize(topic.title)
            sub_ratio = (
                sum(1 for t in title_toks if t in tok_set) / len(title_toks)
                if title_toks
                else 0.0
            )

        matched_chars = sum(len(ch.text) for ch, s in top_chunks if s >= 0.18)
        depth_bonus = min(1.0, matched_chars / 2800.0)

        raw_score = (0.52 * sub_ratio + 0.36 * sim + 0.12 * depth_bonus) * 100.0
        if sim < 0.08 and sub_ratio == 0.0:
            raw_score = 0.0
        score = round(min(100.0, max(0.0, raw_score)), 1)

        if score >= 80.0:
            status = "comprehensive"
        elif score >= 52.0:
            status = "partial"
        elif score >= 20.0:
            status = "brief"
        else:
            status = "missing"

        best_pages: list[int] = []
        for ch, s in top_chunks:
            if s >= 0.15 or (score >= 20.0 and not best_pages):
                for p in range(ch.page_start, ch.page_end + 1):
                    if p not in best_pages:
                        best_pages.append(p)
                    if len(best_pages) >= 5:
                        break
            if len(best_pages) >= 5:
                break
        best_pages.sort()

        if status == "missing":
            strengths = ""
            gaps = "No relevant coverage found for this topic."
        else:
            strengths = (
                f"Covers {len(covered)}/{len(topic.subtopics)} subtopics across {len(best_pages)} page(s)."
                if topic.subtopics
                else f"Relevant material matched across {len(best_pages)} page(s)."
            )
            gaps = (
                f"Missing subtopics: {', '.join(missing[:4])}"
                if missing
                else ""
            )

        evaluations.append(
            NoteTopicEvaluation(
                note_id=note_id,
                filename=filename,
                score=score,
                semantic_similarity=round(sim, 4),
                coverage_status=status,
                covered_subtopics=covered,
                missing_subtopics=missing,
                best_pages=best_pages,
                strengths=strengths,
                gaps=gaps,
            )
        )

    evaluations.sort(key=lambda e: (e.score, e.semantic_similarity), reverse=True)

    best_note_id: str | None = None
    best_note_name: str | None = None
    runner_up_id: str | None = None
    if evaluations and evaluations[0].score >= 20.0:
        best_note_id = evaluations[0].note_id
        best_note_name = evaluations[0].filename
        if len(evaluations) > 1 and evaluations[1].score >= 20.0:
            runner_up_id = evaluations[1].note_id

    if best_note_id is None:
        winner_reason = "None of the uploaded notes provide meaningful coverage of this topic."
    elif len(evaluations) == 1:
        top = evaluations[0]
        winner_reason = (
            f"{top.filename} scored {top.score:.0f}/100 covering "
            f"{len(top.covered_subtopics)}/{len(topic.subtopics) or 1} key concepts."
        )
    else:
        top, sec = evaluations[0], evaluations[1]
        winner_reason = (
            f"{top.filename} ({top.score:.0f}/100) outperforms {sec.filename} ({sec.score:.0f}/100) "
            f"with stronger subtopic coverage ({len(top.covered_subtopics)} vs {len(sec.covered_subtopics)}) "
            f"and higher topic relevance."
        )

    return TopicComparison(
        topic_id=topic.id,
        unit=topic.unit,
        title=topic.title,
        subtopics=topic.subtopics,
        weight=topic.weight,
        best_note_id=best_note_id,
        best_note_name=best_note_name,
        runner_up_note_id=runner_up_id,
        winner_reason=winner_reason,
        evaluations=evaluations,
    )
