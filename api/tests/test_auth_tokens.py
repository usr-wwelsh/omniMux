import httpx
import jwt
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from db.database import Base, get_db
from routers import auth


@pytest.fixture
async def sessions():
    eng = create_async_engine("sqlite+aiosqlite://")
    async with eng.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield async_sessionmaker(eng, expire_on_commit=False)
    await eng.dispose()


@pytest.fixture
async def client(sessions, monkeypatch):
    async def db():
        async with sessions() as s:
            yield s

    async def accept(username, password):
        return True

    monkeypatch.setattr(auth, "validate_credentials", accept)
    api = FastAPI()
    api.include_router(auth.router, prefix="/api")
    api.dependency_overrides[get_db] = db

    @api.get("/whoami")
    async def whoami(user: auth.UserContext = auth.Depends(auth.get_current_user)):
        return {"username": user.username}

    yield httpx.AsyncClient(transport=httpx.ASGITransport(app=api), base_url="http://test")


async def test_revoking_twice_advances_the_generation_each_time(sessions):
    async with sessions() as db:
        assert await auth.revoke_tokens(db, "alice") == 1
    async with sessions() as db:
        assert await auth.revoke_tokens(db, "alice") == 2
    async with sessions() as db:
        assert await auth.current_generation(db, "alice") == 2


async def test_revocation_is_per_user(sessions):
    async with sessions() as db:
        await auth.revoke_tokens(db, "alice")
        assert await auth.current_generation(db, "bob") == 0


async def test_token_without_gen_claim_is_accepted_as_generation_zero(client):
    legacy = jwt.decode(auth._create_token("alice", "pw"), options={"verify_signature": False})
    del legacy["gen"]
    token = jwt.encode(legacy, auth.JWT_SECRET, algorithm=auth.JWT_ALGORITHM)

    resp = await client.get("/whoami", headers={"Authorization": f"Bearer {token}"})

    assert resp.status_code == 200


async def test_login_cookie_lives_as_long_as_the_token(client):
    resp = await client.post("/api/login", json={"username": "u", "password": "p"})

    assert f"Max-Age={auth.JWT_EXPIRY_HOURS * 3600}" in resp.headers["set-cookie"]


async def test_login_cookie_is_httponly_lax_site_wide_and_carries_the_token(client):
    resp = await client.post("/api/login", json={"username": "u", "password": "p"})

    cookie = resp.headers["set-cookie"]
    assert f"{auth.TOKEN_COOKIE}={resp.json()['token']}" in cookie
    assert "HttpOnly" in cookie
    assert "SameSite=lax" in cookie
    assert "Path=/" in cookie


async def test_token_without_role_claim_has_the_user_role(client):
    payload = jwt.decode(auth._create_token("alice", "pw", role="guest"), options={"verify_signature": False})
    del payload["role"]
    token = jwt.encode(payload, auth.JWT_SECRET, algorithm=auth.JWT_ALGORITHM)

    assert auth._decode_token(token).role == "user"


async def test_expired_token_is_rejected_with_401(client):
    payload = jwt.decode(auth._create_token("alice", "pw"), options={"verify_signature": False})
    payload["exp"] = 1
    token = jwt.encode(payload, auth.JWT_SECRET, algorithm=auth.JWT_ALGORITHM)

    with pytest.raises(auth.HTTPException) as err:
        auth._decode_token(token)

    assert err.value.status_code == 401
