import os
from pathlib import Path
from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
load_dotenv(ROOT_DIR / ".env")


class Settings:
    @property
    def ai_provider(self) -> str:
        return os.getenv("AI_PROVIDER", "").strip().lower()

    @property
    def groq_api_key(self) -> str:
        return os.getenv("GROQ_API_KEY", "").strip()

    @property
    def groq_model(self) -> str:
        return os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile").strip()

    @property
    def openrouter_api_key(self) -> str:
        return os.getenv("OPENROUTER_API_KEY", "").strip()

    @property
    def openrouter_model(self) -> str:
        return os.getenv("OPENROUTER_MODEL", "meta-llama/llama-3.3-70b-instruct:free").strip()

    @property
    def gemini_api_key(self) -> str:
        return os.getenv("GEMINI_API_KEY", "").strip()

    @property
    def gemini_model(self) -> str:
        return os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()

    @property
    def hf_token(self) -> str:
        return os.getenv("HF_TOKEN", "").strip()

    @property
    def hf_model(self) -> str:
        return os.getenv("HF_MODEL", "Qwen/Qwen2.5-72B-Instruct").strip()

    @property
    def custom_api_key(self) -> str:
        return os.getenv("AI_API_KEY", "").strip()

    @property
    def custom_base_url(self) -> str:
        return os.getenv("AI_BASE_URL", "").strip()

    @property
    def custom_model(self) -> str:
        return os.getenv("AI_MODEL", "").strip()

    @property
    def cors_origin_list(self) -> list[str]:
        raw = os.getenv("CORS_ORIGINS", "*")
        return [o.strip() for o in raw.split(",") if o.strip()]


settings = Settings()
