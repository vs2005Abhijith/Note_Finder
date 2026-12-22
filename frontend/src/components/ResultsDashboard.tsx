import React from "react";
import {
  Award,
  CheckCircle2,
  Crown,
  Layers,
  RotateCcw,
  AlertTriangle,
} from "lucide-react";
import type { AnalysisResponse } from "../types";

interface ResultsDashboardProps {
  analysis: AnalysisResponse;
  onReset: () => void;
}

function scoreCellClass(score: number): string {
  if (score >= 80) return "bg-emerald-100 text-emerald-900 border-emerald-200";
  if (score >= 60) return "bg-amber-100 text-amber-900 border-amber-200";
  if (score >= 25) return "bg-orange-100 text-orange-900 border-orange-200";
  return "bg-rose-50 text-rose-700 border-rose-200";
}

export const ResultsDashboard: React.FC<ResultsDashboardProps> = ({ analysis, onReset }) => {
  return (
    <div className="space-y-8">
      {/* Top Header Bar */}
      <div className="glass-panel flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">{analysis.syllabus_title}</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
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
                className={`glass-panel rounded-2xl border p-5 bg-white shadow-xs transition ${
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
      <section className="glass-panel rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
        <div className="flex items-center gap-2">
          <Layers className="h-5 w-5 text-indigo-600" />
          <h3 className="text-base font-bold text-slate-900">Syllabus Coverage Matrix</h3>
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
                <tr key={tc.topic_id} className="hover:bg-slate-50 transition">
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
    </div>
  );
};
