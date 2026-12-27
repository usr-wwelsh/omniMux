from datetime import date

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from db.database import Base, get_db
from routers import wrapped
from routers.auth import UserContext, get_current_user


@pytest.fixture
async def app(tmp_path, monkeypatch):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path}/t.db")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    sessions = async_sessionmaker(engine, expire_on_commit=False)

    async def db():
        async with sessions() as session:
            yield session

    monkeypatch.setattr(wrapped, "today", lambda: date(2027, 1, 3))
    api = FastAPI()
    api.include_router(wrapped.router, prefix="/api")
    api.dependency_overrides[get_db] = db
    yield api
    await engine.dispose()


def client(api, username="william", role="user"):
    api.dependency_overrides[get_current_user] = lambda: UserContext(
        username=username, password="x", role=role
    )
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=api), base_url="http://test")


async def test_new_snapshot_comes_back_with_no_previous_year(app):
    body = (await client(app).post("/api/wrapped/2026", json={"counts": {"s1": 4}})).json()

    assert body["counts"] == {"s1": 4}
    assert body["previous"] == {}


async def test_first_snapshot_wins(app):
    c = client(app)
    first = (await c.post("/api/wrapped/2026", json={"counts": {"s1": 4}})).json()

    second = (await c.post("/api/wrapped/2026", json={"counts": {"s1": 99}})).json()

    assert second == first


async def test_previous_year_is_returned_for_subtraction(app, monkeypatch):
    c = client(app)
    await c.post("/api/wrapped/2026", json={"counts": {"s1": 4}})
    monkeypatch.setattr(wrapped, "today", lambda: date(2028, 1, 1))

    body = (await c.post("/api/wrapped/2027", json={"counts": {"s1": 10}})).json()

    assert body["previous"] == {"s1": 4}


async def test_no_two_users_share_a_seed(app, monkeypatch):
    rolls = iter([7, 7, 8])
    monkeypatch.setattr(wrapped.secrets, "randbelow", lambda _: next(rolls))

    a = (await client(app, "a").post("/api/wrapped/2026", json={"counts": {}})).json()
    b = (await client(app, "b").post("/api/wrapped/2026", json={"counts": {}})).json()

    assert (a["seed"], b["seed"]) == (7, 8)


@pytest.mark.parametrize("day,year", [(date(2027, 2, 1), 2026), (date(2027, 1, 3), 2027), (date(2027, 1, 3), 2025)])
async def test_snapshot_only_taken_for_last_year_in_january(app, monkeypatch, day, year):
    monkeypatch.setattr(wrapped, "today", lambda: day)

    res = await client(app).post(f"/api/wrapped/{year}", json={"counts": {}})

    assert res.status_code == 409


async def test_guest_has_no_wrapped(app):
    res = await client(app, role="guest").post("/api/wrapped/2026", json={"counts": {}})

    assert res.status_code == 403


async def test_negative_counts_are_rejected(app):
    res = await client(app).post("/api/wrapped/2026", json={"counts": {"s1": -1}})

    assert res.status_code == 422
