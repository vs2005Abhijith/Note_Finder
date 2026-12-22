import React, { useState } from "react";
import { Plus, Trash2, Check, Sparkles, X } from "lucide-react";
import type { SyllabusTopic } from "../types";

interface TopicEditorProps {
  syllabusTitle: string;
  topics: SyllabusTopic[];
  onChangeTitle: (title: string) => void;
  onChangeTopics: (topics: SyllabusTopic[]) => void;
  onClearPreview: () => void;
}

export const TopicEditor: React.FC<TopicEditorProps> = ({
  syllabusTitle,
  topics,
  onChangeTitle,
  onChangeTopics,
  onClearPreview,
}) => {
  const [newTitle, setNewTitle] = useState("");
  const [newUnit, setNewUnit] = useState("Core Syllabus");
  const [newSubtopics, setNewSubtopics] = useState("");

  const updateTopic = (idx: number, patch: Partial<SyllabusTopic>) => {
    const next = topics.map((t, i) => (i === idx ? { ...t, ...patch } : t));
    onChangeTopics(next);
  };

  const removeTopic = (idx: number) => {
    const next = topics
      .filter((_, i) => i !== idx)
      .map((t, i) => ({ ...t, id: `T${i + 1}` }));
    onChangeTopics(next);
  };

  const addTopic = () => {
    if (!newTitle.trim()) return;
    const nextTopic: SyllabusTopic = {
      id: `T${topics.length + 1}`,
      unit: newUnit.trim() || "Core Syllabus",
      title: newTitle.trim(),
      subtopics: newSubtopics
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      weight: 3,
    };
    onChangeTopics([...topics, nextTopic]);
    setNewTitle("");
    setNewSubtopics("");
  };

  return (
    <div className="glass-panel rounded-2xl border border-indigo-200 bg-indigo-50/40 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-indigo-600" />
          <h3 className="text-sm font-semibold text-slate-900">
            Extracted Syllabus Topics ({topics.length})
          </h3>
          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700">
            <Check className="h-3 w-3" /> Ready for ranking
          </span>
        </div>
        <button
          type="button"
          onClick={onClearPreview}
          className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-700"
        >
          <X className="h-3.5 w-3.5" /> Reset extracted topics
        </button>
      </div>

      <div>
        <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
          Course / Syllabus Title
        </label>
        <input
          type="text"
          value={syllabusTitle}
          onChange={(e) => onChangeTitle(e.target.value)}
          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
        />
      </div>

      <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
        {topics.map((topic, idx) => (
          <div
            key={topic.id}
            className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-xl border border-slate-200 bg-white p-3"
          >
            <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-xs font-mono font-semibold text-slate-600">
              {topic.id}
            </span>
            <input
              type="text"
              value={topic.unit}
              onChange={(e) => updateTopic(idx, { unit: e.target.value })}
              className="sm:w-36 rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-600 focus:border-indigo-500 focus:outline-none"
              placeholder="Unit"
            />
            <input
              type="text"
              value={topic.title}
              onChange={(e) => updateTopic(idx, { title: e.target.value })}
              className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
              placeholder="Topic title"
            />
            <input
              type="text"
              value={topic.subtopics.join(", ")}
              onChange={(e) =>
                updateTopic(idx, {
                  subtopics: e.target.value
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
              className="sm:w-52 rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-600 focus:border-indigo-500 focus:outline-none"
              placeholder="Subtopics (comma-separated)"
            />
            <select
              value={topic.weight}
              onChange={(e) => updateTopic(idx, { weight: Number(e.target.value) })}
              className="rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-700"
              title="Importance weight"
            >
              {[1, 2, 3, 4, 5].map((w) => (
                <option key={w} value={w}>
                  Wt {w}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => removeTopic(idx)}
              className="self-end sm:self-auto rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
              title="Remove topic"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>

      <div className="flex flex-col sm:flex-row gap-2 pt-1">
        <input
          type="text"
          value={newUnit}
          onChange={(e) => setNewUnit(e.target.value)}
          placeholder="Unit"
          className="sm:w-36 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <input
          type="text"
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="Add custom topic title..."
          className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <input
          type="text"
          value={newSubtopics}
          onChange={(e) => setNewSubtopics(e.target.value)}
          placeholder="Subtopics (comma-separated)"
          className="sm:w-48 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <button
          type="button"
          onClick={addTopic}
          className="inline-flex items-center justify-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
        >
          <Plus className="h-3.5 w-3.5" /> Add
        </button>
      </div>
    </div>
  );
};
