from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse

from app.analyzer import run_stateless_analysis
from app.config import settings
from app.exporter import export_markdown
from app.free_ai import FreeAIClient
from app.schemas import (
    AnalysisResponse,
    AnalyzeRequest,
    ParseSyllabusRequest,
    ParsedSyllabus,
)
from app.syllabus_parser import parse_syllabus

app = FastAPI(
    title="NoteFinder API",
    description="Vercel-ready Syllabus & Notes Alignment Ranker using free AI models or built-in BM25 ranking",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list or ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
async def health():
    return {"status": "ok"}


@app.get("/api/config")
async def get_config():
    client = FreeAIClient()
    return {
        "ai_mode": "cloud_free" if client.has_cloud_ai else "built_in",
        "provider": client.active_provider,
        "model": client.active_model,
        "requires_user_key": False,
    }


@app.post("/api/syllabus/parse", response_model=ParsedSyllabus)
async def parse_syllabus_endpoint(payload: ParseSyllabusRequest):
    try:
        client = FreeAIClient()
        return await parse_syllabus(client, payload.syllabus_text)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to parse syllabus: {exc}") from exc


@app.post("/api/analyze", response_model=AnalysisResponse)
async def analyze_endpoint(payload: AnalyzeRequest):
    try:
        client = FreeAIClient()
        return await run_stateless_analysis(
            ai_client=client,
            notes_input=payload.notes,
            syllabus_text=payload.syllabus_text,
            preparsed_topics=payload.preparsed_topics,
            syllabus_title_override=payload.syllabus_title,
            days_until_exam=payload.days_until_exam,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Analysis failed: {exc}") from exc


@app.post("/api/export")
async def export_analysis_markdown(analysis: AnalysisResponse):
    md = export_markdown(analysis)
    return PlainTextResponse(
        content=md,
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="notefinder-{analysis.analysis_id}.md"'},
    )
