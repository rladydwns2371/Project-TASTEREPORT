import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes.catalog import router as catalog_router
from app.api.routes.health import router as health_router
from app.api.routes.reports import router as reports_router
from app.core.config import get_settings
from app.core.http import close_http_client
from app.providers.film_index import get_film_index

logger = logging.getLogger(__name__)
settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    # Read the film list now, so the first search does not pay for it.
    get_film_index()
    if not settings.wikimedia_contact_configured:
        logger.warning(
            "WIKIMEDIA_USER_AGENT에 연락처(URL 또는 이메일)가 없어 영화 검색이 분당 약 10회로 "
            "제한됩니다. 연락처를 넣으면 분당 200회까지 허용됩니다."
        )
    yield
    await close_http_client()


app = FastAPI(
    title=settings.app_name,
    version="0.2.0",
    description="Taste Report의 영화·음악 취향 분석 API",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health_router, prefix=settings.api_prefix)
app.include_router(catalog_router, prefix=settings.api_prefix)
app.include_router(reports_router, prefix=settings.api_prefix)


@app.get("/", include_in_schema=False)
def root() -> dict[str, str]:
    return {"message": settings.app_name, "docs": "/docs"}
