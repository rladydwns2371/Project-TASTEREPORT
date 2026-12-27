from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse

from app.core.config import Settings, get_settings
from app.providers.errors import (
    CatalogProviderRateLimitError,
    CatalogProviderUnavailableError,
)
from app.providers.itunes import ItunesMusicProvider
from app.providers.wikidata import WikidataMovieProvider
from app.schemas.catalog import CatalogSearchResponse

router = APIRouter(prefix="/catalog", tags=["catalog"])


def get_wikidata_provider(
    settings: Annotated[Settings, Depends(get_settings)],
) -> WikidataMovieProvider:
    return WikidataMovieProvider(settings)


def get_itunes_provider(
    settings: Annotated[Settings, Depends(get_settings)],
) -> ItunesMusicProvider:
    return ItunesMusicProvider(settings)


def rate_limited(message: str, error: CatalogProviderRateLimitError) -> JSONResponse:
    """Tell the client when to come back, so it can count down and retry by itself."""
    return JSONResponse(
        status_code=429,
        headers={"Retry-After": str(error.retry_after)},
        content={
            "error": {
                "code": "RATE_LIMITED",
                "message": message,
                "retry_after": error.retry_after,
            }
        },
    )


def unavailable(message: str) -> JSONResponse:
    return JSONResponse(
        status_code=503,
        content={"error": {"code": "CATALOG_PROVIDER_UNAVAILABLE", "message": message}},
    )


@router.get("/movies/search", response_model=CatalogSearchResponse)
async def search_movies(
    query: Annotated[str, Query(min_length=1, max_length=100)],
    provider: Annotated[WikidataMovieProvider, Depends(get_wikidata_provider)],
    scope: Annotated[
        Literal["index", "all"],
        Query(description="`index`는 내장 목록에서 즉시, `all`은 온라인 검색까지 더해 답합니다."),
    ] = "all",
    page: Annotated[int, Query(ge=1, le=1)] = 1,
) -> CatalogSearchResponse | JSONResponse:
    if scope == "index":
        return provider.search_index(query.strip())
    try:
        return await provider.search(query.strip(), page)
    except CatalogProviderRateLimitError as error:
        return rate_limited("영화 검색 요청이 몰려 잠깐 쉬고 있어요.", error)
    except CatalogProviderUnavailableError:
        return unavailable("영화 검색을 잠시 사용할 수 없어요.")


@router.get("/music/search", response_model=CatalogSearchResponse)
async def search_music(
    query: Annotated[str, Query(min_length=1, max_length=100)],
    entity: Literal["artist", "track"],
    provider: Annotated[ItunesMusicProvider, Depends(get_itunes_provider)],
    limit: Annotated[int, Query(ge=1, le=25)] = 15,
) -> CatalogSearchResponse | JSONResponse:
    try:
        return await provider.search(query.strip(), entity, limit)
    except CatalogProviderRateLimitError as error:
        return rate_limited("음악 검색 요청이 몰려 잠깐 쉬고 있어요.", error)
    except CatalogProviderUnavailableError:
        return unavailable("음악 검색을 잠시 사용할 수 없어요.")
