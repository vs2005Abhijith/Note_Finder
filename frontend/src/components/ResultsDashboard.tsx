import React, { useMemo, useState } from "react";
import {
  Award,
  BookOpen,
  CheckCircle2,
  Crown,
  Download,
  FileText,
  Filter,
  Layers,
  RotateCcw,
  Search,
  AlertTriangle,
} from "lucide-react";
import { downloadMarkdownReport } from "../api";
import type { AnalysisResponse, CoverageStatus, TopicComparison } from "../types";

interface ResultsDashboardProps {
  analysis: AnalysisResponse;
  onReset: () => void;
}

const statusStyles: Record<CoverageStatus, { label: string; badge: string; bar: string }> = {
  comprehensive: {
    label: "Comprehensive",
    badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
    bar: "bg-emerald-500",
  },
  partial: {
    label: "Partial",
    badge: "bg-amber-50 text-amber-700 border-amber-200",
    bar: "bg-amber-500",
  },
  brief: {
    label: "Brief",
    badge: "bg-orange-50 text-orange-700 border-orange-200",
    bar: "bg-orange-500",
  },
  missing: {
    label: "Missing",
    badge: "bg-rose-50 text-rose-700 border-rose-200",
    bar: "bg-rose-400",
  },
};

function scoreCellClass(score: number): string {
  if (score >= 80) return "bg-emerald-100 text-emerald-900 border-emerald-200";
  if (score >= 60) return "bg-amber-100 text-amber-900 border-amber-200";
  if (score >= 25) return "bg-orange-100 text-orange-900 border-orange-200";
  return "bg-rose-50 text-rose-700 border-rose-200";
}

export const ResultsDashboard: React.FC<ResultsDashboardProps> = ({ analysis, onReset }) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [unitFilter, setUnitFilter] = useState("ALL");
  const [onlyNonPrimaryWinners, setOnlyNonPrimaryWinners] = useState(false);

  const primaryNoteId = analysis.study_recommendation.primary_note_id;

  const units = useMemo(() => {
    const set = new Set<string>();
    for (const tc of analysis.topic_comparisons) {
      set.add(tc.unit);
    }
    return ["ALL", ...Array.from(set)];
  }, [analysis.topic_comparisons]);

  const filteredTopics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return analysis.topic_comparisons.filter((tc) => {
      if (unitFilter !== "ALL" && tc.unit !== unitFilter) return false;
      if (onlyNonPrimaryWinners && (!tc.best_note_id || tc.best_note_id === primaryNoteId)) {
        return false;
      }
      if (!q) return true;
      return (
        tc.title.toLowerCase().includes(q) ||
        tc.unit.toLowerCase().includes(q) ||
        tc.subtopics.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [analysis.topic_comparisons, searchQuery, unitFilter, onlyNonPrimaryWinners, primaryNoteId]);

  const scrollToTopic = (topicId: string) => {
    const el = document.getElementById(`topic-card-${topicId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <div className="space-y-8">
      {/* Top Header Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-indigo-600 mb-1">
            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 border border-indigo-100">
              {analysis.provider.toUpperCase()} · {analysis.llm_model}
            </span>
            <span className="text-slate-400">•</span>
            <span className="text-slate-500">
              {analysis.topics.length} Syllabus Topics · {analysis.notes.length} Notes Compared
            </span>
            {analysis.days_until_exam !== undefined && analysis.days_until_exam !== null && (
              <>
                <span className="text-slate-400">•</span>
                <span className="rounded-full bg-amber-50 px-2.5 py-0.5 border border-amber-200 text-amber-800 capitalize">
                  {analysis.days_until_exam} day{analysis.days_until_exam === 1 ? "" : "s"} left ·{" "}
                  {analysis.exam_mode} mode
                </span>
              </>
            )}
          </div>
          <h2 className="text-2xl font-bold text-slate-900">{analysis.syllabus_title}</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => downloadMarkdownReport(analysis)}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" /> Export Markdown
          </button>
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <RotateCcw className="h-4 w-4" /> New Comparison
          </button>
        </div>
      </div>

      {/* Overall Note Ranking Leaderboard */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Award className="h-5 w-5 text-amber-500" />
          <h3 className="text-lg font-bold text-slate-900">Overall Syllabus Alignment Ranking</h3>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {analysis.rankings.map((r) => {
            const isFirst = r.rank === 1;
            return (
              <div
                key={r.note_id}
                className={`rounded-2xl border p-5 bg-white shadow-xs transition ${
                  isFirst ? "border-amber-300 ring-1 ring-amber-200" : "border-slate-200"
                }`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold ${
                        isFirst
                          ? "bg-amber-100 text-amber-800 border border-amber-300"
                          : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      #{r.rank}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h4 className="text-base font-bold text-slate-900 truncate" title={r.filename}>
                          {r.filename}
                        </h4>
                        {isFirst && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                            <Crown className="h-3 w-3" /> Best Overall
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {r.page_count} pages · {r.word_count.toLocaleString()} words · ~
                        {r.estimated_study_hours.toFixed(1)} hrs · Won {r.topics_won}/
                        {analysis.topics.length} topics
                        {r.ocr_pages_count && r.ocr_pages_count > 0 ? (
                          <span className="ml-1.5 inline-flex items-center rounded bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 border border-violet-200">
                            OCR ({r.ocr_pages_count}p)
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-2xl font-extrabold text-slate-900">
                      {r.overall_score.toFixed(1)}
                      <span className="text-xs font-medium text-slate-400">/100</span>
                    </div>
                    <div className="text-[11px] font-medium text-slate-500">
                      {r.coverage_percent.toFixed(0)}% coverage
                      {r.time_fit_score !== undefined && r.time_fit_score !== null
                        ? ` · ${r.time_fit_score.toFixed(0)} time fit`
                        : ""}
                    </div>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full ${isFirst ? "bg-indigo-600" : "bg-slate-600"}`}
                    style={{ width: `${Math.min(100, Math.max(2, r.overall_score))}%` }}
                  />
                </div>

                {/* Breakdown Pills */}
                <div className="mt-3.5 flex flex-wrap gap-2 text-[11px] font-medium">
                  <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-emerald-700 border border-emerald-100">
                    {r.topics_comprehensive} Comprehensive
                  </span>
                  <span className="rounded-lg bg-amber-50 px-2.5 py-1 text-amber-700 border border-amber-100">
                    {r.topics_partial} Partial
                  </span>
                  <span className="rounded-lg bg-orange-50 px-2.5 py-1 text-orange-700 border border-orange-100">
                    {r.topics_brief} Brief
                  </span>
                  <span className="rounded-lg bg-rose-50 px-2.5 py-1 text-rose-700 border border-rose-100">
                    {r.topics_missing} Missing
                  </span>
                </div>

                <p className="mt-3 text-xs text-slate-600 leading-relaxed">{r.summary}</p>

                {r.strengths.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {r.strengths.map((st, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700"
                      >
                        <CheckCircle2 className="h-3 w-3 text-emerald-600" /> {st}
                      </span>
                    ))}
                  </div>
                )}

                {r.missing_topics.length > 0 && (
                  <div className="mt-2.5 flex items-start gap-1.5 text-[11px] text-rose-700">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span>
                      <strong>Weak/Missing:</strong> {r.missing_topics.slice(0, 5).join(", ")}
                      {r.missing_topics.length > 5 ? ` (+${r.missing_topics.length - 5} more)` : ""}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Topic × Note Alignment Matrix */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-5 w-5 text-indigo-600" />
            <h3 className="text-base font-bold text-slate-900">Syllabus Coverage Matrix</h3>
          </div>
          <span className="text-xs text-slate-500">Click any topic row to view detailed comparison</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 pr-4 font-semibold">Syllabus Topic</th>
                {analysis.rankings.map((r) => (
                  <th key={r.note_id} className="px-2 py-2.5 font-semibold text-center min-w-[120px]">
                    <div className="truncate max-w-[160px] mx-auto" title={r.filename}>
                      #{r.rank} {r.filename}
                    </div>
                  </th>
                ))}
                <th className="pl-3 py-2.5 font-semibold">Best Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {analysis.topic_comparisons.map((tc) => (
                <tr
                  key={tc.topic_id}
                  onClick={() => scrollToTopic(tc.topic_id)}
                  className="cursor-pointer hover:bg-slate-50 transition"
                >
                  <td className="py-2.5 pr-4">
                    <div className="font-semibold text-slate-900">
                      <span className="font-mono text-slate-400 mr-1.5">{tc.topic_id}</span>
                      {tc.title}
                    </div>
                    <div className="text-[11px] text-slate-500">{tc.unit}</div>
                  </td>
                  {analysis.rankings.map((r) => {
                    const ev = tc.evaluations.find((e) => e.note_id === r.note_id);
                    const score = ev ? ev.score : 0;
                    const isWinner = tc.best_note_id === r.note_id;
                    return (
                      <td key={r.note_id} className="px-2 py-2 text-center">
                        <span
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold ${scoreCellClass(
                            score
                          )}`}
                        >
                          {isWinner && <Crown className="h-3 w-3 text-amber-600" />}
                          {score.toFixed(0)}
                        </span>
                      </td>
                    );
                  })}
                  <td className="pl-3 py-2.5">
                    {tc.best_note_name ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 max-w-[180px] truncate">
                        {tc.best_note_name}
                      </span>
                    ) : (
                      <span className="text-slate-400 italic">None</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Topic-by-Topic Comparison Cards */}
      <section className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-indigo-600" />
            <h3 className="text-lg font-bold text-slate-900">
              Topic-by-Topic Guide: Which Note Is Better?
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search topic or subtopic..."
                className="rounded-xl border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs">
              <Filter className="h-3.5 w-3.5 text-slate-400" />
              <select
                value={unitFilter}
                onChange={(e) => setUnitFilter(e.target.value)}
                className="bg-transparent text-xs font-medium text-slate-700 focus:outline-none"
              >
                {units.map((u) => (
                  <option key={u} value={u}>
                    {u === "ALL" ? "All Units" : u}
                  </option>
                ))}
              </select>
            </div>

            {analysis.notes.length > 1 && (
              <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyNonPrimaryWinners}
                  onChange={(e) => setOnlyNonPrimaryWinners(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Where #{1} isn't best
              </label>
            )}
          </div>
        </div>

        {filteredTopics.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            No topics match the selected filters.
          </div>
        ) : (
          <div className="space-y-4">
            {filteredTopics.map((tc: TopicComparison) => (
              <div
                key={tc.topic_id}
                id={`topic-card-${tc.topic_id}`}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4 scroll-mt-6"
              >
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-mono font-semibold text-slate-600">
                        {tc.topic_id}
                      </span>
                      <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">
                        {tc.unit}
                      </span>
                      <span className="text-[11px] text-slate-400">Weight {tc.weight}/5</span>
                    </div>
                    <h4 className="text-base font-bold text-slate-900">{tc.title}</h4>
                    {tc.subtopics.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {tc.subtopics.map((sub, i) => (
                          <span
                            key={i}
                            className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] text-slate-600"
                          >
                            {sub}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {tc.best_note_name ? (
                    <div className="shrink-0 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-right">
                      <div className="flex items-center justify-end gap-1.5 text-xs font-bold text-emerald-800">
                        <Crown className="h-3.5 w-3.5 text-amber-600" />
                        Best: {tc.best_note_name}
                      </div>
                      <div className="text-[11px] text-emerald-700">
                        {tc.evaluations[0]?.score.toFixed(0)}/100 score
                      </div>
                    </div>
                  ) : (
                    <div className="shrink-0 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700">
                      Not covered in uploaded notes
                    </div>
                  )}
                </div>

                {tc.winner_reason && (
                  <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-4 py-2.5 text-xs text-slate-700">
                    <span className="font-semibold text-slate-900">Why it's better: </span>
                    {tc.winner_reason}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {tc.evaluations.map((ev, idx) => {
                    const st = statusStyles[ev.coverage_status];
                    const isTopicWinner = tc.best_note_id === ev.note_id;
                    return (
                      <div
                        key={ev.note_id}
                        className={`rounded-xl border p-3.5 space-y-2.5 ${
                          isTopicWinner
                            ? "border-emerald-300 bg-emerald-50/20"
                            : "border-slate-200 bg-white"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                            <span className="text-xs font-bold text-slate-900 truncate" title={ev.filename}>
                              {idx + 1}. {ev.filename}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${st.badge}`}>
                              {st.label}
                            </span>
                            <span className="text-sm font-extrabold text-slate-900">
                              {ev.score.toFixed(0)}
                            </span>
                          </div>
                        </div>

                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={`h-full rounded-full ${st.bar}`}
                            style={{ width: `${Math.min(100, Math.max(2, ev.score))}%` }}
                          />
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                          <span>
                            {ev.best_pages.length > 0 ? (
                              <>
                                Pages: <strong className="text-slate-700">{ev.best_pages.map((p) => `p.${p}`).join(", ")}</strong>
                              </>
                            ) : (
                              "Pages: None matched"
                            )}
                          </span>
                          <span>Semantic match: {(ev.semantic_similarity * 100).toFixed(0)}%</span>
                        </div>

                        {ev.strengths && (
                          <p className="text-xs text-slate-700 leading-relaxed">{ev.strengths}</p>
                        )}
                        {ev.gaps && (
                          <p className="text-[11px] text-rose-700">
                            <strong>Gaps:</strong> {ev.gaps}
                          </p>
                        )}

                        {(ev.covered_subtopics.length > 0 || ev.missing_subtopics.length > 0) && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {ev.covered_subtopics.map((s, i) => (
                              <span
                                key={`c-${i}`}
                                className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] text-emerald-700 border border-emerald-100"
                              >
                                ✓ {s}
                              </span>
                            ))}
                            {ev.missing_subtopics.map((s, i) => (
                              <span
                                key={`m-${i}`}
                                className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] text-rose-700 border border-rose-100"
                              >
                                ✕ {s}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
