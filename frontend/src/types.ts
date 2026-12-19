export type CoverageStatus = "comprehensive" | "partial" | "brief" | "missing";
export type ExamPrepMode = "crunch" | "focused" | "standard" | "deep" | "general";

export interface ExtractedPageInput {
  page_number: number;
  text: string;
}

export interface ExtractedNoteInput {
  filename: string;
  page_count: number;
  word_count: number;
  file_size_bytes: number;
  ocr_pages_count: number;
  pages: ExtractedPageInput[];
}

export interface ServerConfig {
  ai_mode: "cloud_free" | "built_in";
  provider: string;
  model: string;
  requires_user_key: boolean;
}

export interface SyllabusTopic {
  id: string;
  unit: string;
  title: string;
  subtopics: string[];
  weight: number;
}

export interface ParsedSyllabus {
  syllabus_title: string;
  topics: SyllabusTopic[];
}

export interface NoteMetadata {
  note_id: string;
  filename: string;
  page_count: number;
  word_count: number;
  file_size_bytes: number;
  ocr_pages_count?: number;
}

export interface NoteTopicEvaluation {
  note_id: string;
  filename: string;
  score: number;
  semantic_similarity: number;
  coverage_status: CoverageStatus;
  covered_subtopics: string[];
  missing_subtopics: string[];
  best_pages: number[];
  strengths: string;
  gaps: string;
}

export interface TopicComparison {
  topic_id: string;
  unit: string;
  title: string;
  subtopics: string[];
  weight: number;
  best_note_id: string | null;
  best_note_name: string | null;
  runner_up_note_id: string | null;
  winner_reason: string;
  evaluations: NoteTopicEvaluation[];
}

export interface NoteRanking {
  rank: number;
  note_id: string;
  filename: string;
  overall_score: number;
  coverage_percent: number;
  avg_topic_score: number;
  time_fit_score?: number | null;
  estimated_study_hours: number;
  topics_comprehensive: number;
  topics_partial: number;
  topics_brief: number;
  topics_missing: number;
  topics_won: number;
  summary: string;
  strengths: string[];
  missing_topics: string[];
  page_count: number;
  word_count: number;
  ocr_pages_count?: number;
}

export interface SupplementalPick {
  topic_id: string;
  topic_title: string;
  recommended_note_id: string;
  recommended_note_name: string;
  recommended_score: number;
  primary_score: number;
  score_diff: number;
  reason: string;
}

export interface StudyRecommendation {
  primary_note_id: string;
  primary_note_name: string;
  summary: string;
  supplemental_picks: SupplementalPick[];
}

export interface AnalysisResponse {
  analysis_id: string;
  created_at: string;
  provider: string;
  llm_model: string;
  embedding_model: string;
  syllabus_title: string;
  days_until_exam?: number | null;
  exam_mode: ExamPrepMode;
  topics: SyllabusTopic[];
  notes: NoteMetadata[];
  rankings: NoteRanking[];
  topic_comparisons: TopicComparison[];
  study_recommendation: StudyRecommendation;
}
