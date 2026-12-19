import type {
  AnalysisResponse,
  ExtractedNoteInput,
  ParsedSyllabus,
  ServerConfig,
  SyllabusTopic,
} from "./types";

async function handleJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      if (err?.detail) detail = typeof err.detail === "string" ? err.detail : JSON.stringify(err.detail);
    } catch {
      // ignore parse failure
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export async function fetchServerConfig(): Promise<ServerConfig> {
  const res = await fetch("/api/config");
  return handleJson<ServerConfig>(res);
}

export async function parseSyllabusPreview(syllabusText: string): Promise<ParsedSyllabus> {
  const res = await fetch("/api/syllabus/parse", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ syllabus_text: syllabusText }),
  });
  return handleJson<ParsedSyllabus>(res);
}

export async function runStatelessAnalysis(params: {
  notes: ExtractedNoteInput[];
  syllabusText: string;
  preparsedTopics?: SyllabusTopic[] | null;
  syllabusTitle?: string;
  daysUntilExam?: number | null;
}): Promise<AnalysisResponse> {
  const res = await fetch("/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      syllabus_text: params.syllabusText,
      syllabus_title: params.syllabusTitle?.trim() || null,
      preparsed_topics: params.preparsedTopics?.length ? params.preparsedTopics : null,
      days_until_exam: params.daysUntilExam ?? null,
      notes: params.notes,
    }),
  });
  return handleJson<AnalysisResponse>(res);
}

export async function downloadMarkdownReport(analysis: AnalysisResponse): Promise<void> {
  const res = await fetch("/api/export", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(analysis),
  });
  if (!res.ok) {
    throw new Error(`Export failed (${res.status})`);
  }
  const md = await res.text();
  const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `notefinder-${analysis.analysis_id}.md`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
