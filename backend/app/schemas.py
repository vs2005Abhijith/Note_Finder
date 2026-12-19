from typing import Literal, Optional
from pydantic import BaseModel, Field


CoverageStatus = Literal["comprehensive", "partial", "brief", "missing"]
ExamPrepMode = Literal["crunch", "focused", "standard", "deep", "general"]


class ExtractedPageInput(BaseModel):
    page_number: int = Field(..., ge=1)
    text: str = ""


class ExtractedNoteInput(BaseModel):
    filename: str
    page_count: int = Field(..., ge=1)
    word_count: int = Field(default=0, ge=0)
    file_size_bytes: int = Field(default=0, ge=0)
    ocr_pages_count: int = Field(default=0, ge=0)
    pages: list[ExtractedPageInput] = Field(default_factory=list)


class SyllabusTopic(BaseModel):
    id: str = Field(..., description="Short unique topic ID like T1, T2")
    unit: str = Field(default="Core Syllabus", description="Unit or module name")
    title: str = Field(..., description="Topic title")
    subtopics: list[str] = Field(default_factory=list, description="Key subtopics or concepts")
    weight: int = Field(default=3, ge=1, le=5, description="Relative importance 1-5")


class ParsedSyllabus(BaseModel):
    syllabus_title: str = Field(default="Course Syllabus")
    topics: list[SyllabusTopic] = Field(default_factory=list)


class ParseSyllabusRequest(BaseModel):
    syllabus_text: str


class AnalyzeRequest(BaseModel):
    syllabus_text: str = ""
    syllabus_title: Optional[str] = None
    preparsed_topics: Optional[list[SyllabusTopic]] = None
    days_until_exam: Optional[int] = Field(default=None, ge=0, le=365)
    notes: list[ExtractedNoteInput] = Field(default_factory=list)


class NoteMetadata(BaseModel):
    note_id: str
    filename: str
    page_count: int
    word_count: int
    file_size_bytes: int
    ocr_pages_count: int = 0


class NoteTopicEvaluation(BaseModel):
    note_id: str
    filename: str
    score: float = Field(..., ge=0, le=100)
    semantic_similarity: float = Field(..., ge=0, le=1)
    coverage_status: CoverageStatus
    covered_subtopics: list[str] = Field(default_factory=list)
    missing_subtopics: list[str] = Field(default_factory=list)
    best_pages: list[int] = Field(default_factory=list)
    strengths: str = ""
    gaps: str = ""


class TopicComparison(BaseModel):
    topic_id: str
    unit: str
    title: str
    subtopics: list[str] = Field(default_factory=list)
    weight: int = 3
    best_note_id: Optional[str] = None
    best_note_name: Optional[str] = None
    runner_up_note_id: Optional[str] = None
    winner_reason: str = ""
    evaluations: list[NoteTopicEvaluation] = Field(default_factory=list)


class NoteRanking(BaseModel):
    rank: int
    note_id: str
    filename: str
    overall_score: float = Field(..., ge=0, le=100)
    coverage_percent: float = Field(..., ge=0, le=100)
    avg_topic_score: float = Field(..., ge=0, le=100)
    time_fit_score: Optional[float] = Field(default=None, ge=0, le=100)
    estimated_study_hours: float = 0.0
    topics_comprehensive: int = 0
    topics_partial: int = 0
    topics_brief: int = 0
    topics_missing: int = 0
    topics_won: int = 0
    summary: str = ""
    strengths: list[str] = Field(default_factory=list)
    missing_topics: list[str] = Field(default_factory=list)
    page_count: int = 0
    word_count: int = 0
    ocr_pages_count: int = 0


class SupplementalPick(BaseModel):
    topic_id: str
    topic_title: str
    recommended_note_id: str
    recommended_note_name: str
    recommended_score: float
    primary_score: float
    score_diff: float
    reason: str


class StudyRecommendation(BaseModel):
    primary_note_id: str
    primary_note_name: str
    summary: str
    supplemental_picks: list[SupplementalPick] = Field(default_factory=list)


class AnalysisResponse(BaseModel):
    analysis_id: str
    created_at: str
    provider: str
    llm_model: str
    embedding_model: str
    syllabus_title: str
    days_until_exam: Optional[int] = None
    exam_mode: ExamPrepMode = "general"
    topics: list[SyllabusTopic]
    notes: list[NoteMetadata]
    rankings: list[NoteRanking]
    topic_comparisons: list[TopicComparison]
    study_recommendation: StudyRecommendation
