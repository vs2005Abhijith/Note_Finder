import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { createWorker } from "tesseract.js";
import type { ExtractedNoteInput, ExtractedPageInput } from "./types";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

// Cache extracted PDFs in memory for the session so re-runs with different exam days are instant
const _sessionCache = new Map<string, ExtractedNoteInput>();

function fileCacheKey(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

function stripRepeatedBoilerplate(pages: ExtractedPageInput[]): ExtractedPageInput[] {
  if (pages.length < 4) return pages;

  const linePageCounts = new Map<string, number>();
  for (const p of pages) {
    const uniq = new Set(
      p.text
        .split("\n")
        .map((ln) => ln.trim())
        .filter((ln) => ln.length > 0 && ln.length <= 120)
    );
    for (const ln of uniq) {
      linePageCounts.set(ln, (linePageCounts.get(ln) ?? 0) + 1);
    }
  }

  const threshold = Math.max(3, Math.floor(pages.length * 0.45));
  const boilerplate = new Set<string>();
  for (const [ln, cnt] of linePageCounts.entries()) {
    if (cnt >= threshold) boilerplate.add(ln);
  }
  if (boilerplate.size === 0) return pages;

  return pages.map((p) => ({
    page_number: p.page_number,
    text: p.text
      .split("\n")
      .filter((ln) => !boilerplate.has(ln.trim()))
      .join("\n")
      .trim(),
  }));
}

function countWords(text: string): number {
  const m = text.trim().match(/\S+/g);
  return m ? m.length : 0;
}

export async function extractPdfInBrowser(
  file: File,
  onProgress?: (message: string) => void
): Promise<ExtractedNoteInput> {
  const cacheKey = fileCacheKey(file);
  const cached = _sessionCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  onProgress?.(`Reading ${file.name}...`);
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
  const pageCount = pdf.numPages;

  let pages: ExtractedPageInput[] = [];
  for (let pnum = 1; pnum <= pageCount; pnum++) {
    const page = await pdf.getPage(pnum);
    const content = await page.getTextContent();
    let lastY: number | null = null;
    const lines: string[] = [];
    let currentLine: string[] = [];

    for (const item of content.items) {
      if (!("str" in item)) continue;
      const str = item.str;
      const y = Array.isArray(item.transform) ? item.transform[5] : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 4 && currentLine.length > 0) {
        lines.push(currentLine.join(" ").trim());
        currentLine = [];
      }
      if (str.trim()) currentLine.push(str);
      if (y !== null) lastY = y;
    }
    if (currentLine.length > 0) {
      lines.push(currentLine.join(" ").trim());
    }

    pages.push({
      page_number: pnum,
      text: lines.join("\n").replace(/[ \t]+/g, " ").trim(),
    });
  }

  pages = stripRepeatedBoilerplate(pages);
  let totalWords = pages.reduce((acc, p) => acc + countWords(p.text), 0);
  const avgWords = totalWords / Math.max(1, pageCount);
  const mostlyScanned = pageCount >= 2 && avgWords < 25;

  const sparsePages = pages.filter((p) => countWords(p.text) < 18 && (mostlyScanned || totalWords === 0));
  let ocrCount = 0;

  if (sparsePages.length > 0) {
    const worker = await createWorker("eng");
    try {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");

      for (let i = 0; i < sparsePages.length; i++) {
        const target = sparsePages[i];
        onProgress?.(
          `Scanned PDF detected — OCR reading ${file.name} (${i + 1}/${sparsePages.length} pages)...`
        );
        const page = await pdf.getPage(target.page_number);
        const viewport = page.getViewport({ scale: 1.6 });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);

        if (ctx) {
          await page.render({ canvasContext: ctx, viewport, canvas }).promise;
          const result = await worker.recognize(canvas);
          const ocrText = (result.data.text || "").trim();
          if (ocrText) {
            target.text = target.text
              ? `${target.text}\n${ocrText}`.trim()
              : ocrText;
            ocrCount += 1;
          }
        }
      }
    } finally {
      await worker.terminate();
    }
  }

  totalWords = pages.reduce((acc, p) => acc + countWords(p.text), 0);
  if (totalWords === 0) {
    throw new Error(`'${file.name}' contained no readable text even after OCR.`);
  }

  const extracted: ExtractedNoteInput = {
    filename: file.name,
    page_count: pageCount,
    word_count: totalWords,
    file_size_bytes: file.size,
    ocr_pages_count: ocrCount,
    pages,
  };
  _sessionCache.set(cacheKey, extracted);
  return extracted;
}
