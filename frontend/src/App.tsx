import React, { useRef, useState } from "react";
import {
  AlertCircle,
  BookMarked,
  CalendarClock,
  Clock,
  FileText,
  FileUp,
  History,
  Loader2,
  Play,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import {
  parseSyllabusPreview,
  runStatelessAnalysis,
} from "./api";
import { ResultsDashboard } from "./components/ResultsDashboard";
import { TopicEditor } from "./components/TopicEditor";
import { extractPdfInBrowser } from "./pdfExtractor";
import type {
  AnalysisResponse,
  ExtractedNoteInput,
  SyllabusTopic,
} from "./types";

const HISTORY_STORAGE_KEY = "notefinder_history_v2";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function loadLocalHistory(): AnalysisResponse[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (raw) return JSON.parse(raw) as AnalysisResponse[];
  } catch {
    // ignore storage errors
  }
  return [];
}

function saveLocalHistory(items: AnalysisResponse[]): void {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(items.slice(0, 12)));
  } catch {
    // ignore quota errors
  }
}

export default function App() {
  // Inputs
  const [syllabusMode, setSyllabusMode] = useState<"both" | "pdf" | "text">("both");
  const [syllabusPdf, setSyllabusPdf] = useState<File | null>(null);
  const [syllabusText, setSyllabusText] = useState("");
  const [noteFiles, setNoteFiles] = useState<File[]>([]);
  const [daysUntilExam, setDaysUntilExam] = useState<string>("7");

  // Optional topic preview/edit
  const [previewingTopics, setPreviewingTopics] = useState(false);
  const [extractedTitle, setExtractedTitle] = useState("");
  const [extractedTopics, setExtractedTopics] = useState<SyllabusTopic[] | null>(null);

  // Running progress & Results
  const [isRunning, setIsRunning] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressMsg, setProgressMsg] = useState("");
  const [analysisResult, setAnalysisResult] = useState<AnalysisResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Client-side History
  const [history, setHistory] = useState<AnalysisResponse[]>(() => loadLocalHistory());
  const [showHistory, setShowHistory] = useState(false);

  const syllabusInputRef = useRef<HTMLInputElement | null>(null);
  const notesInputRef = useRef<HTMLInputElement | null>(null);

  const addNoteFiles = (files: FileList | File[]) => {
    const incoming = Array.from(files).filter((f) => f.name.toLowerCase().endsWith(".pdf"));
    if (incoming.length === 0) {
      setErrorMsg("Please select PDF files (.pdf) for notes.");
      return;
    }
    setErrorMsg(null);
    setNoteFiles((prev) => {
      const existingKeys = new Set(prev.map((f) => `${f.name}:${f.size}`));
      const merged = [...prev];
      for (const f of incoming) {
        if (!existingKeys.has(`${f.name}:${f.size}`)) {
          merged.push(f);
        }
      }
      return merged;
    });
  };

  const removeNoteFile = (idx: number) => {
    setNoteFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const hasSyllabusInput =
    Boolean(syllabusPdf) || Boolean(syllabusText.trim()) || Boolean(extractedTopics?.length);

  const buildCombinedSyllabusText = async (
    onProgress?: (msg: string) => void
  ): Promise<string> => {
    const parts: string[] = [];
    if (syllabusPdf) {
      const extracted = await extractPdfInBrowser(syllabusPdf, onProgress);
      parts.push(
        extracted.pages
          .filter((p) => p.text.trim())
          .map((p) => `[Page ${p.page_number}]\n${p.text}`)
          .join("\n\n")
      );
    }
    if (syllabusText.trim()) {
      parts.push(syllabusText.trim());
    }
    return parts.join("\n\n").trim();
  };

  const handlePreviewTopics = async () => {
    setErrorMsg(null);
    setPreviewingTopics(true);
    try {
      const combined = await buildCombinedSyllabusText();
      if (!combined) {
        throw new Error("Provide a syllabus PDF or paste syllabus text.");
      }
      const parsed = await parseSyllabusPreview(combined);
      setExtractedTitle(parsed.syllabus_title);
      setExtractedTopics(parsed.topics);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to parse syllabus topics.");
    } finally {
      setPreviewingTopics(false);
    }
  };

  const handleAnalyze = async () => {
    setErrorMsg(null);
    if (!hasSyllabusInput) {
      setErrorMsg("Please upload a syllabus PDF or paste your syllabus text.");
      return;
    }
    if (noteFiles.length === 0) {
      setErrorMsg("Please upload at least one notes PDF to compare.");
      return;
    }

    const parsedDays =
      daysUntilExam.trim() === "" ? null : Math.max(0, Math.floor(Number(daysUntilExam)));
    if (parsedDays !== null && Number.isNaN(parsedDays)) {
      setErrorMsg("Please enter a valid number of days left until the exam.");
      return;
    }

    setIsRunning(true);
    setAnalysisResult(null);
    setProgressPct(5);
    setProgressMsg("Preparing PDFs in browser...");

    try {
      const extractedNotes: ExtractedNoteInput[] = [];
      for (let i = 0; i < noteFiles.length; i++) {
        const f = noteFiles[i];
        const basePct = 8 + Math.round((i / noteFiles.length) * 55);
        setProgressPct(basePct);
        const extracted = await extractPdfInBrowser(f, (msg) => {
          setProgressMsg(msg);
        });
        extractedNotes.push(extracted);
      }

      let combinedSyllabus = "";
      if (!extractedTopics?.length) {
        setProgressPct(68);
        setProgressMsg("Reading syllabus...");
        combinedSyllabus = await buildCombinedSyllabusText((msg) => setProgressMsg(msg));
      }

      setProgressPct(78);
      setProgressMsg("Aligning syllabus topics & ranking notes with AI...");

      const result = await runStatelessAnalysis({
        notes: extractedNotes,
        syllabusText: combinedSyllabus,
        preparsedTopics: extractedTopics,
        syllabusTitle: extractedTitle || undefined,
        daysUntilExam: parsedDays,
      });

      setProgressPct(100);
      setProgressMsg("Analysis complete!");
      setAnalysisResult(result);

      const nextHistory = [result, ...history.filter((h) => h.analysis_id !== result.analysis_id)];
      setHistory(nextHistory);
      saveLocalHistory(nextHistory);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not complete analysis.");
    } finally {
      setIsRunning(false);
    }
  };

  const handleDeletePast = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const next = history.filter((item) => item.analysis_id !== id);
    setHistory(next);
    saveLocalHistory(next);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 sm:px-6 py-3.5">
          <div
            onClick={() => {
              setAnalysisResult(null);
            }}
            className="flex items-center gap-2.5 cursor-pointer"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
              <BookMarked className="h-5 w-5" />
            </div>
            <div>
              <span className="text-base font-bold tracking-tight text-slate-900">NoteFinder</span>
              <span className="hidden sm:inline-block ml-2 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
                Free AI Syllabus Ranker
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <History className="h-4 w-4 text-slate-500" />
              <span className="hidden sm:inline">History</span>
              {history.length > 0 && (
                <span className="rounded-full bg-slate-100 px-1.5 py-0.2 text-[10px] font-semibold text-slate-600">
                  {history.length}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 py-8">
        {/* Saved History Drawer */}
        {showHistory && (
          <div className="mb-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-slate-500" />
                <h2 className="text-sm font-bold text-slate-900">Recent Analyses</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowHistory(false)}
                className="text-xs text-slate-500 hover:text-slate-700"
              >
                Close
              </button>
            </div>
            {history.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">No saved analyses yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {history.map((item) => {
                  const top = item.rankings[0];
                  return (
                    <div
                      key={item.analysis_id}
                      onClick={() => {
                        setAnalysisResult(item);
                        setShowHistory(false);
                      }}
                      className="group flex items-start justify-between gap-2 rounded-xl border border-slate-200 p-3.5 cursor-pointer hover:border-indigo-300 hover:bg-indigo-50/30 transition"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {item.syllabus_title}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500">
                          Top: <strong className="text-slate-700">{top?.filename ?? "N/A"}</strong> (
                          {top ? top.overall_score.toFixed(0) : 0}/100)
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          {item.notes.length} notes · {item.topics.length} topics · {item.provider}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => handleDeletePast(item.analysis_id, e)}
                        className="rounded-lg p-1 text-slate-300 opacity-0 group-hover:opacity-100 hover:bg-rose-50 hover:text-rose-600 transition"
                        title="Delete saved analysis"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Error Alert */}
        {errorMsg && (
          <div className="mb-6 flex items-start justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3.5 text-sm text-rose-800">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="h-5 w-5 shrink-0 mt-0.5 text-rose-600" />
              <div>
                <div className="font-semibold">Action needed</div>
                <p className="text-xs mt-0.5">{errorMsg}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="rounded-lg p-1 text-rose-500 hover:bg-rose-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Results View */}
        {analysisResult ? (
          <ResultsDashboard
            analysis={analysisResult}
            onReset={() => {
              setAnalysisResult(null);
            }}
          />
        ) : (
          <div className="space-y-6">
            {/* Hero Intro */}
            <div className="text-center max-w-2xl mx-auto space-y-2 pb-2">
              <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
                Rank Your Study Notes Against Any Syllabus
              </h1>
              <p className="text-sm text-slate-600">
                Upload your course syllabus and notes PDFs—no API key required. Automatically reads
                normal or scanned PDFs, ranks which note fits your exam timeline best, and shows{" "}
                <strong className="text-slate-800">which note is better for each topic</strong>.
              </p>
            </div>

            {/* Live Progress Banner */}
            {isRunning && (
              <div className="rounded-2xl border border-indigo-200 bg-white p-6 shadow-sm space-y-3">
                <div className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2.5 font-semibold text-slate-900">
                    <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
                    <span>{progressMsg || "Analyzing notes..."}</span>
                  </div>
                  <span className="font-mono text-xs font-bold text-indigo-600">
                    {progressPct}%
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-indigo-600 transition-all duration-300"
                    style={{ width: `${Math.max(4, progressPct)}%` }}
                  />
                </div>
              </div>
            )}

            {/* Two-column Upload Workspace */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Syllabus Input Card */}
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs flex flex-col justify-between space-y-4">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-base font-bold text-slate-900">1. Course Syllabus</h2>
                      <p className="text-xs text-slate-500">Upload a syllabus PDF, paste text, or both</p>
                    </div>
                    <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-medium">
                      {(["both", "pdf", "text"] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setSyllabusMode(m)}
                          className={`rounded-lg px-2.5 py-1 capitalize transition ${
                            syllabusMode === m
                              ? "bg-white text-slate-900 shadow-xs"
                              : "text-slate-500 hover:text-slate-700"
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>

                  {(syllabusMode === "both" || syllabusMode === "pdf") && (
                    <div>
                      <input
                        ref={syllabusInputRef}
                        type="file"
                        accept=".pdf,application/pdf"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0] ?? null;
                          setSyllabusPdf(file);
                          setExtractedTopics(null);
                        }}
                      />
                      {syllabusPdf ? (
                        <div className="flex items-center justify-between rounded-xl border border-indigo-200 bg-indigo-50/50 px-3.5 py-2.5">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <FileText className="h-4 w-4 shrink-0 text-indigo-600" />
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900 truncate">
                                {syllabusPdf.name}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {formatBytes(syllabusPdf.size)}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSyllabusPdf(null);
                              setExtractedTopics(null);
                            }}
                            className="rounded-lg p-1 text-slate-400 hover:bg-white hover:text-rose-600"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => syllabusInputRef.current?.click()}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault();
                            const f = e.dataTransfer.files?.[0];
                            if (f && f.name.toLowerCase().endsWith(".pdf")) {
                              setSyllabusPdf(f);
                              setExtractedTopics(null);
                            }
                          }}
                          className="w-full rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/60 px-4 py-5 text-center hover:border-indigo-400 hover:bg-indigo-50/30 transition"
                        >
                          <FileUp className="h-6 w-6 mx-auto text-slate-400 mb-1.5" />
                          <div className="text-xs font-semibold text-slate-700">
                            Drop syllabus PDF here or click to browse
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">PDF format supported</div>
                        </button>
                      )}
                    </div>
                  )}

                  {(syllabusMode === "both" || syllabusMode === "text") && (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-semibold text-slate-700">
                          Paste Syllabus Outline / Topics
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setSyllabusText(
                              "Operating Systems (CS301)\n\n" +
                                "Unit 1: Process Management & CPU Scheduling\n" +
                                "- Process states, PCB, context switching\n" +
                                "- Scheduling algorithms: FCFS, SJF, SRTF, Round Robin, Priority\n\n" +
                                "Unit 2: Synchronization & Deadlocks\n" +
                                "- Critical section, mutexes, semaphores, classic problems\n" +
                                "- Deadlock conditions, Banker's algorithm, detection & recovery\n\n" +
                                "Unit 3: Memory Management & Virtual Memory\n" +
                                "- Paging, segmentation, TLB, page replacement (FIFO, LRU, Optimal)"
                            );
                            setExtractedTopics(null);
                          }}
                          className="text-[11px] font-medium text-indigo-600 hover:text-indigo-700"
                        >
                          Insert sample syllabus
                        </button>
                      </div>
                      <textarea
                        rows={6}
                        value={syllabusText}
                        onChange={(e) => {
                          setSyllabusText(e.target.value);
                          setExtractedTopics(null);
                        }}
                        placeholder="Paste units, modules, topics, or learning outcomes here..."
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                      />
                    </div>
                  )}
                </div>

                <div className="pt-1 flex items-center justify-between gap-2 border-t border-slate-100">
                  <span className="text-[11px] text-slate-500">
                    Optional: inspect extracted topics before ranking
                  </span>
                  <button
                    type="button"
                    disabled={previewingTopics || !hasSyllabusInput || isRunning}
                    onClick={handlePreviewTopics}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                  >
                    {previewingTopics ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    Preview Topics
                  </button>
                </div>
              </div>

              {/* Notes PDFs Card */}
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs flex flex-col justify-between space-y-4">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-base font-bold text-slate-900">2. Notes PDFs to Rank</h2>
                      <p className="text-xs text-slate-500">
                        Upload 2 or more notes PDFs to compare side by side
                      </p>
                    </div>
                    {noteFiles.length > 0 && (
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                        {noteFiles.length} file{noteFiles.length > 1 ? "s" : ""}
                      </span>
                    )}
                  </div>

                  <input
                    ref={notesInputRef}
                    type="file"
                    accept=".pdf,application/pdf"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files) addNoteFiles(e.target.files);
                      e.target.value = "";
                    }}
                  />

                  <button
                    type="button"
                    onClick={() => notesInputRef.current?.click()}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (e.dataTransfer.files) addNoteFiles(e.dataTransfer.files);
                    }}
                    className="w-full rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center hover:border-indigo-400 hover:bg-indigo-50/30 transition"
                  >
                    <UploadCloud className="h-8 w-8 mx-auto text-indigo-500 mb-2" />
                    <div className="text-sm font-semibold text-slate-800">
                      Drag &amp; drop note PDFs here, or click to select
                    </div>
                    <div className="text-xs text-slate-400 mt-1">
                      Supports lecture slides, textbook chapters, and scanned PDFs (auto-OCR in browser)
                    </div>
                  </button>

                  {noteFiles.length > 0 && (
                    <div className="max-h-52 overflow-y-auto space-y-2 pr-1">
                      {noteFiles.map((file, idx) => (
                        <div
                          key={`${file.name}-${file.size}`}
                          className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-indigo-100 text-[11px] font-bold text-indigo-700">
                              N{idx + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900 truncate">
                                {file.name}
                              </div>
                              <div className="text-[11px] text-slate-500">{formatBytes(file.size)}</div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeNoteFile(idx)}
                            className="rounded-lg p-1 text-slate-400 hover:bg-white hover:text-rose-600"
                            title="Remove file"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3">
                  <div className="text-[11px] text-slate-500">
                    No API key required · Processed fast
                  </div>
                  <button
                    type="button"
                    disabled={isRunning || !hasSyllabusInput || noteFiles.length === 0}
                    onClick={handleAnalyze}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition"
                  >
                    {isRunning ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Play className="h-4 w-4 fill-current" />
                    )}
                    {isRunning ? "Analyzing..." : "Analyze & Rank Notes"}
                  </button>
                </div>
              </div>
            </div>

            {/* Exam Timeline Card */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                    <CalendarClock className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      3. How many days left until your exam?
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {(() => {
                        if (daysUntilExam.trim() === "") {
                          return "General Mode: ranks notes purely by syllabus alignment & topic depth.";
                        }
                        const d = Number(daysUntilExam);
                        if (Number.isNaN(d) || d < 0) return "Enter 0 or more days.";
                        if (d <= 2) {
                          return "Crunch Mode (0–2 days): prioritizes concise, high-yield notes you can finish in time.";
                        }
                        if (d <= 7) {
                          return "Focused Prep (3–7 days): balances syllabus coverage with realistic study volume.";
                        }
                        if (d <= 21) {
                          return "Standard Prep (8–21 days): favors thorough alignment with mild pace adjustment.";
                        }
                        return "Deep Mastery (22+ days): maximizes topic depth and comprehensive explanations.";
                      })()}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {[
                    { label: "1 day", val: "1" },
                    { label: "3 days", val: "3" },
                    { label: "7 days", val: "7" },
                    { label: "14 days", val: "14" },
                    { label: "30 days", val: "30" },
                    { label: "No deadline", val: "" },
                  ].map((preset) => {
                    const active = daysUntilExam === preset.val;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setDaysUntilExam(preset.val)}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                          active
                            ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}

                  <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5">
                    <input
                      type="number"
                      min={0}
                      max={365}
                      value={daysUntilExam}
                      onChange={(e) => setDaysUntilExam(e.target.value)}
                      placeholder="Custom"
                      aria-label="Days left until exam"
                      className="w-16 bg-transparent text-xs font-bold text-slate-900 focus:outline-none"
                    />
                    <span className="text-[11px] font-medium text-slate-500">days</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Optional Pre-Extracted Topic Editor */}
            {extractedTopics && (
              <TopicEditor
                syllabusTitle={extractedTitle}
                topics={extractedTopics}
                onChangeTitle={setExtractedTitle}
                onChangeTopics={setExtractedTopics}
                onClearPreview={() => setExtractedTopics(null)}
              />
            )}
          </div>
        )}
      </main>
    </div>
  );
}
