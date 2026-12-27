import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select

from db.database import init_db, async_session
from db.models import Download
from routers import auth, search, download, devices, playlists, tagger, settings, songs, guest, discovery, library, context, update, covers, wrapped


async def _recover_stuck_downloads() -> None:
    """Re-queue any downloads that were interrupted by a previous restart."""
    from routers.download import _spawn_download

    stuck_statuses = ["queued", "downloading", "analyzing", "tagging", "scanning"]
    async with async_session() as session:
        result = await session.execute(
            select(Download).where(Download.status.in_(stuck_statuses))
        )
        stuck = result.scalars().all()

    for dl in stuck:
        if dl.navidrome_username and dl.navidrome_password:
            # Reset to queued so status is accurate before re-spawning
            async with async_session() as session:
                d = await session.get(Download, dl.id)
                if d:
                    d.status = "queued"
                    d.progress = 0
                    d.error = None
                    await session.commit()
            _spawn_download(dl.id, dl.navidrome_username, dl.navidrome_password)


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    await _recover_stuck_downloads()
    yield
    await library.close_shared_client()


def load_cors_origins(raw: str | None) -> list[str]:
    origins = [o.strip() for o in (raw or "").split(",")]
    return [o for o in origins if o and o != "*"]


app = FastAPI(title="omniMux API", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=load_cors_origins(os.environ.get("OMNIMUX_CORS_ORIGINS")),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router, prefix="/api/auth", tags=["auth"])
app.include_router(guest.router, prefix="/api/auth", tags=["auth"])
app.include_router(search.router, prefix="/api/search", tags=["search"])
app.include_router(download.router, prefix="/api", tags=["download"])
app.include_router(devices.router, prefix="/api", tags=["devices"])
app.include_router(playlists.router, prefix="/api", tags=["playlists"])
app.include_router(tagger.router, prefix="/api", tags=["tagger"])
app.include_router(settings.router, prefix="/api", tags=["settings"])
app.include_router(songs.router, prefix="/api", tags=["songs"])
app.include_router(discovery.router, prefix="/api", tags=["discovery"])
app.include_router(library.router, prefix="/api", tags=["library"])
app.include_router(context.router, prefix="/api", tags=["context"])
app.include_router(update.router, prefix="/api", tags=["update"])
app.include_router(covers.router, prefix="/api", tags=["covers"])
app.include_router(wrapped.router, prefix="/api", tags=["wrapped"])


@app.get("/api/health")
async def health():
    return {"status": "ok"}
