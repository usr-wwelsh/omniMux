import asyncio
import random

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from db.database import get_db
from db.models import Download
from routers.auth import get_current_user, UserContext
from services import cache
from services.discovery import similar_tracks, enrich_images
from services.navidrome import get_frequent_albums

router = APIRouter()

_DISCOVER_TTL = 3600
_IMG_TTL = 7 * 24 * 3600
_IMG_MISS_TTL = 600  # retry failures after 10 min instead of poisoning for a week
_SEED_BUDGET = 20.0  # stay under the reverse proxy's timeout; lookups are cached, so the next load goes further


async def _gather_within(coros, timeout: float) -> list[list]:
    tasks = [asyncio.ensure_future(c) for c in coros]
    await asyncio.wait(tasks, timeout=timeout)
    results: list[list] = []
    for task in tasks:
        if not task.done():
            task.cancel()
            results.append([])
        elif task.exception():
            results.append([])
        else:
            results.append(task.result())
    await asyncio.gather(*tasks, return_exceptions=True)
    return results


class DiscoverResult(BaseModel):
    artist: str
    title: str
    image_url: str = ""
    score: float = 0.0
    seed_artist: str = ""


@router.get("/discover", response_model=list[DiscoverResult])
async def discover(
    limit: int = Query(100, ge=1, le=500),
    fresh: bool = Query(False),
    user: UserContext = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    cache_key = f"discover:{user.username}:{limit}"
    if not fresh:
        cached = cache.get(cache_key, _DISCOVER_TTL)
        if cached is not None:
            return cached

    result = await session.execute(
        select(Download.title, Download.artist)
        .where(Download.status == "completed")
    )
    rows = result.all()
    if not rows:
        return []

    owned: set[tuple[str, str]] = {
        (t.lower().strip(), a.lower().strip()) for t, a in rows
    }
    owned_artists: set[str] = {a.lower().strip() for _, a in rows}

    # Tracks with no real artist metadata (download_worker falls back to
    # "Unknown") can't seed a meaningful recommendation — there is nothing to look up
    # to look up and the UI badge would just read "Because you like Unknown".
    seedable_rows = [(t, a) for t, a in rows if a.lower().strip() not in ("", "unknown")]

    n_rows = len(seedable_rows)
    third = n_rows // 3
    eras = [
        seedable_rows[:third] if third > 0 else [],
        seedable_rows[third : 2 * third] if third > 0 else [],
        seedable_rows[2 * third :] if third > 0 else seedable_rows,
    ]
    # Random era-spanning seeds for breadth. (title, artist, is_favorite)
    seeds: list[tuple[str, str, bool]] = []
    for era in eras:
        if era:
            seeds.extend((t, a, False) for t, a in random.sample(era, min(7, len(era))))

    # Bias seeds toward what you actually listen to: pull most-played artists from
    # Navidrome's play counts and seed from a track you own by each of them.
    rows_by_artist: dict[str, list] = {}
    for t, a in seedable_rows:
        rows_by_artist.setdefault(a.lower().strip(), []).append((t, a))
    fav_albums = await get_frequent_albums(user.username, user.password, count=20)
    seen_fav: set[str] = set()
    for _, art in fav_albums:
        k = art.lower().strip()
        if not k or k in seen_fav or k not in rows_by_artist:
            continue
        seen_fav.add(k)
        t, a = random.choice(rows_by_artist[k])
        seeds.insert(0, (t, a, True))  # front-load favorites
        if len(seen_fav) >= 6:
            break

    results = await _gather_within(
        [similar_tracks(artist, title, limit=50) for title, artist, _ in seeds],
        _SEED_BUDGET,
    )

    all_tracks = []
    for (_, seed_art, is_fav), tracks in zip(seeds, results):
        for t in tracks:
            # Nudge favorite-seeded suggestions up so they surface in "Featured".
            score = min(1.0, t.get("score", 0.0) * 1.25 + 0.05) if is_fav else t.get("score", 0.0)
            all_tracks.append({**t, "score": score, "seed_artist": str(seed_art)})
    random.shuffle(all_tracks)

    seen: set[tuple[str, str]] = set()
    artist_count: dict[str, int] = {}
    suggestions: list[dict] = []

    for t in all_tracks:
        key = (t["title"].lower().strip(), t["artist"].lower().strip())
        artist_key = t["artist"].lower().strip()

        if key in seen or key in owned:
            continue

        if artist_key in owned_artists:
            if artist_count.get(artist_key, 0) >= 2:
                continue
            artist_count[artist_key] = artist_count.get(artist_key, 0) + 1

        seen.add(key)
        suggestions.append(t)

        if len(suggestions) >= limit:
            break

    results_out = [
        DiscoverResult(
            artist=t["artist"],
            title=t["title"],
            score=t.get("score", 0.0),
            seed_artist=t.get("seed_artist", ""),
        )
        for t in suggestions
    ]

    # Avoid caching tiny result sets — usually means upstream rate-limited us.
    if len(results_out) >= max(10, limit // 5):
        cache.set(cache_key, results_out, _DISCOVER_TTL)
    return results_out


class ImageRequest(BaseModel):
    artist: str
    title: str


@router.post("/discover/images", response_model=list[DiscoverResult])
async def discover_images(
    tracks: list[ImageRequest],
    user: UserContext = Depends(get_current_user),
):
    cached_results: list[dict] = []
    to_fetch: list[dict] = []

    for t in tracks:
        img_key = f"img:{t.artist}:{t.title}"
        cached_url = cache.get(img_key, _IMG_TTL)
        if cached_url is not None:
            cached_results.append({"artist": t.artist, "title": t.title, "image": cached_url})
        else:
            to_fetch.append({"artist": t.artist, "title": t.title})

    if to_fetch:
        try:
            await asyncio.wait_for(enrich_images(to_fetch), timeout=15.0)
        except asyncio.TimeoutError:
            pass
        for t in to_fetch:
            img = t.get("image", "")
            key = f"img:{t['artist']}:{t['title']}"
            cache.set(key, img, _IMG_TTL if img else _IMG_MISS_TTL)
        cached_results.extend(to_fetch)

    return [
        DiscoverResult(artist=t["artist"], title=t["title"], image_url=t.get("image", ""))
        for t in cached_results
    ]
