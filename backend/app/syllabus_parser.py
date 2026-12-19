import re

from app.free_ai import FreeAIClient
from app.schemas import ParsedSyllabus, SyllabusTopic

SYLLABUS_SYSTEM_PROMPT = """You are an expert academic curriculum analyst.
Given raw syllabus text, extract a clean, structured list of syllabus topics.

Rules:
1. Group topics under their Unit / Module / Section name when present (e.g., "Unit 1: Process Management"). If no units exist, use "Core Syllabus".
2. Each topic should represent a distinct, teachable syllabus topic (typically 4 to 25 topics total).
3. Include 2 to 8 concise `subtopics` (key terms, algorithms, theorems, or concepts explicitly mentioned or directly implied by that topic).
4. Assign `weight` from 1 to 5 based on emphasis/hours/credits in the syllabus (default 3).
5. Assign sequential IDs: T1, T2, T3, ...
6. Infer a concise `syllabus_title` (course name or subject title).
"""


def parse_syllabus_heuristic(syllabus_text: str) -> ParsedSyllabus:
    """Zero-key deterministic syllabus parser fallback."""
    lines = [ln.strip() for ln in syllabus_text.splitlines() if ln.strip()]
    syllabus_title = "Course Syllabus"
    if lines:
        first = re.sub(r"^(course|subject|syllabus)\s*[:\-]\s*", "", lines[0], flags=re.IGNORECASE).strip()
        if 3 <= len(first) <= 90 and not re.match(r"^(unit|module|chapter|part)\s*\d+", first, re.IGNORECASE):
            syllabus_title = first

    unit_re = re.compile(r"^(unit|module|chapter|section|part)\s*[-–:]?\s*[ivx0-9]+\b.*", re.IGNORECASE)
    bullet_re = re.compile(r"^[-*•\u2022]\s+(.*)$")
    numbered_re = re.compile(r"^(?:\d+[\.\)]|[a-zA-Z][\.\)])\s+(.*)$")

    current_unit = "Core Syllabus"
    topics: list[SyllabusTopic] = []
    pending_subtopics: list[str] = []

    def push_topic(title: str, subs: list[str]) -> None:
        clean_title = re.sub(r"[:\-–]+$", "", title).strip()
        if not clean_title or len(clean_title) < 3:
            return
        # Split comma/semicolon lists inside "Topic: sub1, sub2, sub3"
        if ":" in clean_title and not subs:
            head, tail = clean_title.split(":", 1)
            if len(head.strip()) >= 3 and len(tail.strip()) >= 4:
                clean_title = head.strip()
                subs = [s.strip() for s in re.split(r"[,;]", tail) if s.strip()]
        topics.append(
            SyllabusTopic(
                id=f"T{len(topics) + 1}",
                unit=current_unit,
                title=clean_title[:120],
                subtopics=subs[:8],
                weight=3,
            )
        )

    for idx, ln in enumerate(lines):
        if idx == 0 and ln == syllabus_title:
            continue
        if unit_re.match(ln):
            if pending_subtopics and topics:
                topics[-1].subtopics.extend(pending_subtopics)
                topics[-1].subtopics = topics[-1].subtopics[:8]
                pending_subtopics = []
            current_unit = ln[:90]
            # If unit line has subtopics after colon and looks like single topic
            continue

        b_match = bullet_re.match(ln)
        n_match = numbered_re.match(ln)
        if b_match:
            item = b_match.group(1).strip()
            parts = [p.strip() for p in re.split(r"[,;]", item) if p.strip()]
            if ":" in item:
                head, tail = item.split(":", 1)
                push_topic(head.strip(), [p.strip() for p in re.split(r"[,;]", tail) if p.strip()])
            elif len(parts) >= 2 and len(item) > 40:
                push_topic(parts[0], parts[1:])
            elif topics:
                topics[-1].subtopics = (topics[-1].subtopics + parts)[:8]
            else:
                push_topic(item, [])
            continue

        if n_match:
            push_topic(n_match.group(1).strip(), [])
            continue

        # Plain non-bullet line inside a unit
        if len(ln) <= 140:
            push_topic(ln, [])
        else:
            # Long comma-separated paragraph -> split by sentences/semicolons
            segments = [s.strip() for s in re.split(r"[.;]", ln) if len(s.strip()) >= 6]
            for seg in segments[:6]:
                push_topic(seg, [])

    if not topics and lines:
        for ln in lines[:12]:
            push_topic(ln, [])

    return ParsedSyllabus(syllabus_title=syllabus_title, topics=topics[:30])


async def parse_syllabus(ai_client: FreeAIClient, syllabus_text: str) -> ParsedSyllabus:
    trimmed = syllabus_text.strip()
    if len(trimmed) < 10:
        raise ValueError("Syllabus input is too short to extract topics.")

    if len(trimmed) > 35000:
        trimmed = trimmed[:35000] + "\n...[truncated]..."

    if ai_client.has_cloud_ai:
        parsed = await ai_client.generate_json(
            system_prompt=SYLLABUS_SYSTEM_PROMPT,
            user_prompt=f"Extract structured syllabus topics from the following syllabus:\n\n{trimmed}",
            response_schema=ParsedSyllabus,
            temperature=0.1,
        )
        if parsed and parsed.topics:
            cleaned_topics: list[SyllabusTopic] = []
            for topic in parsed.topics:
                title = topic.title.strip()
                if not title:
                    continue
                cleaned_topics.append(
                    SyllabusTopic(
                        id=f"T{len(cleaned_topics) + 1}",
                        unit=topic.unit.strip() or "Core Syllabus",
                        title=title,
                        subtopics=[s.strip() for s in topic.subtopics if s.strip()],
                        weight=max(1, min(5, int(topic.weight))),
                    )
                )
            if cleaned_topics:
                return ParsedSyllabus(
                    syllabus_title=parsed.syllabus_title.strip() or "Course Syllabus",
                    topics=cleaned_topics,
                )

    heuristic = parse_syllabus_heuristic(trimmed)
    if not heuristic.topics:
        raise ValueError("Could not identify any syllabus topics from the provided input.")
    return heuristic
