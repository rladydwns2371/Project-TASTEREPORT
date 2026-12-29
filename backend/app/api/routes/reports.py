import logging
from typing import Annotated

from fastapi import APIRouter, Depends, Response
from fastapi.responses import JSONResponse

from app.core.ai_guard import visitor_address
from app.core.config import Settings, get_settings
from app.providers.ai_errors import AnalysisError
from app.providers.claude import ClaudeAnalysisProvider
from app.schemas.reports import (
    AnalyzeRequest,
    FanLineResponse,
    MovieCardReport,
    MusicCardReport,
    RecommendationResponse,
)
from app.services.fallback_report import build_fallback_report

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/reports", tags=["reports"])


def get_analysis_provider(
    settings: Annotated[Settings, Depends(get_settings)],
    visitor: Annotated[str | None, Depends(visitor_address)],
) -> ClaudeAnalysisProvider:
    return ClaudeAnalysisProvider(settings, visitor)


def error_response(status_code: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=status_code, content={"error": {"code": code, "message": message}}
    )


@router.post("/{theme}/analyze", response_model=MovieCardReport | MusicCardReport)
async def analyze_report(
    theme: str,
    request: AnalyzeRequest,
    response: Response,
    provider: Annotated[ClaudeAnalysisProvider, Depends(get_analysis_provider)],
) -> MovieCardReport | MusicCardReport | JSONResponse:
    if theme not in {"movie", "music"} or request.theme != theme:
        return error_response(422, "VALIDATION_ERROR", "분석 테마와 답변 형식이 일치하지 않습니다.")
    try:
        return await provider.analyze(request)
    except AnalysisError as exc:
        logger.warning("Card analysis fallback theme=%s error=%s", theme, type(exc).__name__)
        return build_fallback_report(request, exc.reason)
    finally:
        response.headers["Server-Timing"] = ", ".join(provider.timings)


@router.post("/{theme}/recommendations", response_model=RecommendationResponse)
async def recommend_report(
    theme: str,
    request: AnalyzeRequest,
    response: Response,
    provider: Annotated[ClaudeAnalysisProvider, Depends(get_analysis_provider)],
) -> RecommendationResponse | JSONResponse:
    if theme not in {"movie", "music"} or request.theme != theme:
        return error_response(422, "VALIDATION_ERROR", "추천 테마와 답변 형식이 일치하지 않습니다.")
    try:
        return await provider.recommend(request)
    except AnalysisError as exc:
        logger.warning("Recommendations unavailable theme=%s error=%s", theme, type(exc).__name__)
        is_configured = exc.reason != "not_configured"
        return RecommendationResponse(
            items=[],
            complete=False,
            message=(
                "추천을 잠시 준비하지 못했어요. 다시 시도해 주세요."
                if is_configured
                else "지금은 AI 추천이 연결되어 있지 않아요."
            ),
            retryable=is_configured,
        )
    finally:
        response.headers["Server-Timing"] = ", ".join(provider.timings)


@router.post("/{theme}/fan-line", response_model=FanLineResponse)
async def fan_line_report(
    theme: str,
    request: AnalyzeRequest,
    response: Response,
    provider: Annotated[ClaudeAnalysisProvider, Depends(get_analysis_provider)],
) -> FanLineResponse | JSONResponse:
    if theme not in {"movie", "music"} or request.theme != theme:
        return error_response(422, "VALIDATION_ERROR", "테마와 답변 형식이 일치하지 않습니다.")
    try:
        return await provider.write_fan_line(request)
    except AnalysisError as exc:
        # An extra. The report is complete without it, so nobody has to hear of the failure.
        logger.warning("Fan line unavailable theme=%s error=%s", theme, type(exc).__name__)
        return FanLineResponse()
    finally:
        response.headers["Server-Timing"] = ", ".join(provider.timings)
