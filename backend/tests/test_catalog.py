from fastapi.testclient import TestClient

from app.api.routes.catalog import get_itunes_provider, get_wikidata_provider
from app.main import app
from app.providers.errors import CatalogProviderRateLimitError, CatalogProviderUnavailableError
from app.schemas.catalog import (
    CatalogAttribution,
    CatalogImageCredit,
    CatalogItem,
    CatalogSearchResponse,
)

client = TestClient(app)


def wikidata_attribution() -> CatalogAttribution:
    return CatalogAttribution(
        provider="wikidata",
        label="Wikidata · Wikimedia Commons",
        notice="영화 정보는 CC0 Wikidata를 사용합니다.",
        url="https://www.wikidata.org/",
    )


class FakeMovieProvider:
    def search_index(self, query: str) -> CatalogSearchResponse:
        assert query == "괴"
        return CatalogSearchResponse(
            items=[], page=1, has_more=True, attribution=wikidata_attribution()
        )

    async def search(self, query: str, page: int) -> CatalogSearchResponse:
        assert query == "괴물"
        assert page == 1
        return CatalogSearchResponse(
            items=[
                CatalogItem(
                    provider="wikidata",
                    provider_id="Q488222",
                    item_type="movie",
                    title="괴물",
                    detail="봉준호",
                    release_year=2006,
                    image_url="https://upload.wikimedia.org/example.jpg",
                    image_credit=CatalogImageCredit(
                        creator="Example Author",
                        license="CC BY 2.0",
                        source_url="https://commons.wikimedia.org/wiki/File:Example.jpg",
                    ),
                    external_url="https://www.wikidata.org/wiki/Q488222",
                )
            ],
            page=1,
            has_more=False,
            attribution=wikidata_attribution(),
        )


class UnavailableMovieProvider:
    async def search(self, query: str, page: int) -> CatalogSearchResponse:
        raise CatalogProviderUnavailableError


class RateLimitedMovieProvider:
    async def search(self, query: str, page: int) -> CatalogSearchResponse:
        raise CatalogProviderRateLimitError(retry_after=14)


class FakeMusicProvider:
    async def search(self, query: str, entity: str, limit: int) -> CatalogSearchResponse:
        assert query == "아이유"
        assert entity == "track"
        assert limit == 15
        return CatalogSearchResponse(
            items=[
                CatalogItem(
                    provider="itunes",
                    provider_id="1732231761",
                    item_type="track",
                    title="Love wins all",
                    subtitle="아이유",
                    detail="The Winning",
                    release_year=2024,
                    external_url="https://music.apple.com/kr/album/example",
                )
            ],
            page=1,
            has_more=False,
            attribution=CatalogAttribution(
                provider="itunes",
                label="Apple iTunes Search",
                notice="Search results provided by the Apple iTunes Search API.",
                url="https://www.apple.com/itunes/",
            ),
        )


def test_search_movies_maps_provider_response() -> None:
    app.dependency_overrides[get_wikidata_provider] = lambda: FakeMovieProvider()
    try:
        response = client.get("/api/catalog/movies/search", params={"query": "괴물"})
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    payload = response.json()
    assert payload["items"][0]["provider"] == "wikidata"
    assert payload["items"][0]["title"] == "괴물"
    assert payload["items"][0]["image_credit"]["license"] == "CC BY 2.0"
    assert payload["attribution"]["provider"] == "wikidata"


def test_index_scope_accepts_a_single_letter() -> None:
    app.dependency_overrides[get_wikidata_provider] = lambda: FakeMovieProvider()
    try:
        response = client.get(
            "/api/catalog/movies/search", params={"query": "괴", "scope": "index"}
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert response.json()["has_more"] is True


def test_search_movies_maps_provider_failure_safely() -> None:
    app.dependency_overrides[get_wikidata_provider] = lambda: UnavailableMovieProvider()
    try:
        response = client.get("/api/catalog/movies/search", params={"query": "괴물"})
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "CATALOG_PROVIDER_UNAVAILABLE"


def test_rate_limit_tells_the_client_when_to_retry() -> None:
    app.dependency_overrides[get_wikidata_provider] = lambda: RateLimitedMovieProvider()
    try:
        response = client.get("/api/catalog/movies/search", params={"query": "괴물"})
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 429
    assert response.headers["Retry-After"] == "14"
    assert response.json()["error"]["code"] == "RATE_LIMITED"
    assert response.json()["error"]["retry_after"] == 14


def test_search_music_maps_provider_response() -> None:
    app.dependency_overrides[get_itunes_provider] = lambda: FakeMusicProvider()
    try:
        response = client.get(
            "/api/catalog/music/search",
            params={"query": "아이유", "entity": "track"},
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    payload = response.json()
    assert payload["items"][0]["provider"] == "itunes"
    assert payload["items"][0]["title"] == "Love wins all"
    assert payload["attribution"]["provider"] == "itunes"


def test_catalog_search_rejects_an_empty_query() -> None:
    response = client.get("/api/catalog/music/search", params={"query": "", "entity": "track"})
    assert response.status_code == 422
