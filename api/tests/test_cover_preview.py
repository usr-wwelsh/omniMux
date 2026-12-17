import httpx
import pytest
from fastapi import FastAPI

from routers import covers
from routers.auth import UserContext, get_user_flexible
from services import covers as covers_service

JPEG = b"\xff\xd8\xff\xe0" + b"j" * 64
CAA = "https://coverartarchive.org/release/x/front-500"


def make_client(role="user"):
    api = FastAPI()
    api.include_router(covers.router, prefix="/api")
    user = UserContext(username="tester", password="secret", role=role)
    api.dependency_overrides[get_user_flexible] = lambda: user
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=api), base_url="http://test")


def remote(monkeypatch, handler):
    monkeypatch.setattr(
        covers_service, "_client",
        lambda: httpx.AsyncClient(transport=httpx.MockTransport(handler), follow_redirects=False),
    )


async def test_serves_a_remote_cover_from_our_own_origin(monkeypatch):
    remote(monkeypatch, lambda req: httpx.Response(200, content=JPEG))

    resp = await make_client().get("/api/covers/preview", params={"url": CAA})

    assert resp.status_code == 200
    assert resp.content == JPEG
    assert resp.headers["content-type"] == "image/jpeg"


async def test_labels_the_image_by_its_bytes_not_the_remote_header(monkeypatch):
    remote(monkeypatch, lambda req: httpx.Response(200, content=JPEG, headers={"content-type": "text/html"}))

    resp = await make_client().get("/api/covers/preview", params={"url": CAA})

    assert resp.headers["content-type"] == "image/jpeg"


async def test_refuses_hosts_outside_the_allowlist(monkeypatch):
    called = []
    remote(monkeypatch, lambda req: called.append(req) or httpx.Response(200, content=JPEG))

    resp = await make_client().get("/api/covers/preview", params={"url": "https://evil.example/a.jpg"})

    assert resp.status_code == 400
    assert called == []


async def test_refuses_a_body_that_is_not_an_image(monkeypatch):
    remote(monkeypatch, lambda req: httpx.Response(200, content=b"<html>not an image</html>"))

    resp = await make_client().get("/api/covers/preview", params={"url": CAA})

    assert resp.status_code == 415


async def test_guests_cannot_use_the_proxy(monkeypatch):
    called = []
    remote(monkeypatch, lambda req: called.append(req) or httpx.Response(200, content=JPEG))

    resp = await make_client(role="guest").get("/api/covers/preview", params={"url": CAA})

    assert resp.status_code == 403
    assert called == []


async def test_responses_are_cacheable_but_private(monkeypatch):
    remote(monkeypatch, lambda req: httpx.Response(200, content=JPEG))

    resp = await make_client().get("/api/covers/preview", params={"url": CAA})

    assert "private" in resp.headers["cache-control"]
    assert "max-age" in resp.headers["cache-control"]
    assert resp.headers["x-content-type-options"] == "nosniff"
