# NoteFinder — Vercel-Ready Syllabus & Notes Alignment Ranker

NoteFinder compares multiple study/lecture notes PDFs against a course syllabus, ranks which notes fit your exam timeline best overall, and tells you **which note is better for every individual syllabus topic**.

## Key Features

- **No API Key Asked From Users**: End users simply upload their syllabus and notes PDFs—zero login or API key setup prompt.
- **Works With ANY Free AI Model (or Zero-Key Built-in Engine)**:
  - Automatically works out-of-the-box with zero keys using the built-in **BM25 + subtopic alignment engine**.
  - Optionally configure **any free cloud AI model** in Vercel Environment Variables (`GROQ_API_KEY`, `OPENROUTER_API_KEY` with `:free` models, `GEMINI_API_KEY`, `HF_TOKEN`, or generic `AI_API_KEY` + `AI_BASE_URL` + `AI_MODEL`).
- **Vercel-Ready Serverless Architecture**:
  - PDF parsing and scanned-PDF OCR (`pdfjs-dist` + `tesseract.js`) run directly in the user's browser so large or scanned PDFs never hit Vercel's 4.5 MB payload limit or 250 MB bundle limit.
  - Stateless FastAPI backend exposed at `api/index.py` with `vercel.json`.
- **Exam-Day Aware Ranking**: Adjusts scoring and study strategy based on days remaining until the exam (`Crunch`, `Focused`, `Standard`, `Deep`, or `General`).

## Deploy to Vercel

1. Push this repository to GitHub (or deploy directly with `vercel`).
2. Import the project in **Vercel** and leave **Root Directory** empty / `.` (the repository root — do **not** set it to `backend` or `frontend`). `vercel.json` automatically builds `frontend/` and deploys `api/index.py`.
3. *(Optional, for AI-enhanced explanations)* Add **any one** free-tier environment variable in **Vercel Project Settings → Environment Variables** (see `.env.example`):
   - `GROQ_API_KEY` (e.g. `llama-3.3-70b-versatile`)
   - `OPENROUTER_API_KEY` (e.g. `meta-llama/llama-3.3-70b-instruct:free`)
   - `GEMINI_API_KEY` (e.g. `gemini-2.5-flash`)
   - `HF_TOKEN` (e.g. `Qwen/Qwen2.5-72B-Instruct`)
   - Or `AI_API_KEY` + `AI_BASE_URL` + `AI_MODEL` for any OpenAI-compatible free model.

If no env var is set (or if a free cloud quota is hit), NoteFinder seamlessly falls back to its built-in zero-key BM25 ranker.

## Local Development

```bash
# Backend tests
cd backend && ./.venv/bin/pytest -v

# Run backend & frontend locally
./start.sh
```
