import json
import secrets
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from db.database import get_db
from db.models import WrappedSnapshot
from routers.auth import get_current_user, UserContext

router = APIRouter()

MAX_TRACKS = 200_000


def today() -> date:
    return date.today()


class Snapshot(BaseModel):
    counts: dict[str, int] = Field(max_length=MAX_TRACKS)


def require_member(user: UserContext = Depends(get_current_user)) -> UserContext:
    if user.role == "guest":
        raise HTTPException(status_code=403, detail="Guests have no Wrapped")
    return user


async def _payload(db: AsyncSession, row: WrappedSnapshot) -> dict:
    before = await db.get(WrappedSnapshot, (row.username, row.year - 1))
    return {
        "year": row.year,
        "seed": row.seed,
        "counts": json.loads(row.counts),
        "previous": json.loads(before.counts) if before else {},
    }


async def _unused_seed(db: AsyncSession) -> int:
    while True:
        seed = secrets.randbelow(2**32)
        taken = await db.scalar(select(WrappedSnapshot.seed).where(WrappedSnapshot.seed == seed))
        if taken is None:
            return seed


@router.post("/wrapped/{year}")
async def save_wrapped(
    year: int,
    body: Snapshot,
    user: UserContext = Depends(require_member),
    db: AsyncSession = Depends(get_db),
):
    now = today()
    if now.month != 1 or year != now.year - 1:
        raise HTTPException(status_code=409, detail="Snapshots are taken in January for the year before")
    if any(count < 0 for count in body.counts.values()):
        raise HTTPException(status_code=422, detail="Negative play count")
    row = await db.get(WrappedSnapshot, (user.username, year))
    if not row:
        row = WrappedSnapshot(
            username=user.username, year=year,
            seed=await _unused_seed(db), counts=json.dumps(body.counts),
        )
        db.add(row)
        await db.commit()
    return await _payload(db, row)
