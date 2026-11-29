import asyncio
import json
import os
import re
import subprocess
from urllib.parse import quote

import httpx

from services import albums, cache

_CK = bytes([0x4f, 0x2a, 0x71, 0x93, 0x1c, 0x8b])
_AK = bytes([34, 66, 41, 247, 116, 185, 28, 91, 38, 220])


def _dk(data: bytes) -> str:
    return bytes(b ^ _CK[i % len(_CK)] for i, b in enumerate(data)).decode()


ACOUSTID_KEY = os.environ.get("ACOUSTID_KEY") or _dk(_AK)
_MB_HEADERS = {"User-Agent": "omniMux/0.1 (omnimux.wwel.sh)"}


def _run_fpcalc(path: str) -> tuple[int, str] | None:
    try:
        result = subprocess.run(
            ["fpcalc", "-json", path],
            capture_output=True, text=True, timeout=30,
        )
        if result.returncode != 0:
            return None
        data = json.loads(result.stdout)
        return int(data["duration"]), data["fingerprint"]
    except Exception:
        return None


def _parse_release(rel: dict, rec: dict) -> dict | None:
    """Flatten one AcoustID release into a candidate the album resolver can vote on."""
    if not isinstance(rel, dict) or not rel.get("id"):
        return None

    date = rel.get("date") or {}
    artists = rel.get("artists") or []
    entry = {
        "id": rel["id"],
        "title": rel.get("title", ""),
        "artist": artists[0].get("name", "") if artists else "",
        "year": date.get("year") or 0,
        "month": date.get("month") or 0,
        "day": date.get("day") or 0,
        "track_count": rel.get("track_count") or 0,
        "release_group_id": (rel.get("releasegroup") or {}).get("id", ""),
        "recording_title": rec.get("title", ""),
        "recording_id": rec.get("id", ""),
    }

    rec_artists = rec.get("artists") or []
    if rec_artists:
        entry["recording_artist"] = rec_artists[0].get("name", "")

    # Track position, when the lookup returned mediums
    for medium in rel.get("mediums") or []:
        tracks = medium.get("tracks") or []
        if tracks:
            entry["track_number"] = tracks[0].get("position") or 0
            entry["medium"] = medium.get("position") or 0
            break

    # A release whose artist differs from the recording's is a compilation of
    # other people's work — Navidrome needs that flagged or it splits by artist.
    if entry["artist"] and entry.get("recording_artist"):
        entry["is_compilation"] = albums.norm_album(entry["artist"]) == "various artists"

    return entry


async def fingerprint_lookup(
    path: str, album_hint: str = "", release_mbid: str = ""
) -> dict | None:
    """Canonical metadata for one local file, from AcoustID/MusicBrainz.

    Returns every release the recording appears on under `releases`, because one
    file cannot decide which of them is "the" album — only the set of files can.
    An `album`/`release_mbid` is filled in only when a hint pins it or the file's
    own candidates are unambiguous; otherwise the caller keeps what it had.
    """
    fp_result = await asyncio.to_thread(_run_fpcalc, path)
    if not fp_result:
        return None
    duration, fp = fp_result

    for attempt in range(3):
        try:
            async with httpx.AsyncClient(timeout=15) as client:
                resp = await client.get(
                    "https://api.acoustid.org/v2/lookup",
                    params={
                        "client": ACOUSTID_KEY,
                        "duration": duration,
                        "fingerprint": fp,
                        # "releases" and "releasegroups" are alternatives, not
                        # additive — asking for both returns neither. "tracks" is
                        # what carries each release's track positions.
                        "meta": "recordings releases tracks",
                    },
                )
            data = resp.json()
            break
        except Exception:
            await asyncio.sleep(2 ** attempt)
    else:
        return None

    if data.get("status") != "ok" or not data.get("results"):
        return None

    best = max(data["results"], key=lambda r: r.get("score", 0))
    if best.get("score", 0) < 0.85:
        return None

    recordings = best.get("recordings", [])
    if not recordings:
        return None

    # Several recordings can share a fingerprint (remasters, re-releases). Take
    # title/artist from the most-sourced one, but collect releases from all of
    # them so the album resolver sees every release the track could belong to.
    rec = max(recordings, key=lambda r: r.get("sources", 0))
    meta: dict = {"title": rec.get("title", ""), "mbid": rec.get("id", "")}
    artists = rec.get("artists") or []
    if artists:
        meta["artist"] = artists[0].get("name", "")
        meta["artist_mbid"] = artists[0].get("id", "")

    candidates: list[dict] = []
    seen: set[str] = set()
    for recording in recordings:
        for rel in recording.get("releases") or []:
            entry = _parse_release(rel, recording)
            if entry and entry["id"] not in seen:
                seen.add(entry["id"])
                candidates.append(entry)
    meta["releases"] = candidates

    chosen = albums.choose_release(
        [candidates], hint_album=album_hint, hint_release_mbid=release_mbid, min_coverage=1.0
    )
    if chosen:
        meta["album"] = chosen.get("title", "")
        meta["release_mbid"] = chosen.get("id", "")
        num = albums.track_number(candidates, chosen.get("id", ""))
        if num:
            meta["track_number"] = num

    return meta


async def mb_release_ids(artist: str, album: str, limit: int) -> list[str]:
    """Releases whose title matches the album, best match first, so alternate
    editions (deluxe, regional, reissue) each get a chance to supply art."""
    query = f'release:"{album}" AND artist:"{artist}"' if artist else f'release:"{album}"'
    data = await _musicbrainz_get(
        "https://musicbrainz.org/ws/2/release",
        {"query": query, "fmt": "json", "limit": 25},
    )
    target = albums.norm_album(album)
    releases = [r for r in data.get("releases") or [] if albums.norm_album(r.get("title", "")) == target]
    releases.sort(key=lambda r: -r.get("score", 0))
    return [r["id"] for r in releases[:limit] if r.get("id")]


async def mb_search_release(artist: str, album: str) -> dict | None:
    """Find a release by name, for tracks that aren't downloaded yet.

    Prefers the earliest official release in the release group so an album and its
    reissues collapse onto one identity.
    """
    query = f'release:"{album}" AND artist:"{artist}"' if artist else f'release:"{album}"'
    data = await _musicbrainz_get(
        "https://musicbrainz.org/ws/2/release",
        {"query": query, "fmt": "json", "limit": 10},
    )
    releases = data.get("releases") or []
    if not releases:
        return None

    target = albums.norm_album(album)
    matches = [r for r in releases if albums.norm_album(r.get("title", "")) == target] or releases

    def rank(r: dict) -> tuple:
        credit = r.get("artist-credit") or []
        name = credit[0].get("name", "") if credit else ""
        date = (r.get("date") or "").replace("-", "")
        return (
            r.get("score", 0),
            -int(date.ljust(8, "0")) if date else -99999999,
            albums.norm_album(name) == albums.norm_album(artist),
        )

    best = max(matches, key=rank)
    credit = best.get("artist-credit") or []
    date = (best.get("date") or "").split("-")
    group = best.get("release-group") or {}
    return {
        "id": best.get("id", ""),
        "title": best.get("title", ""),
        "artist": credit[0].get("name", "") if credit else "",
        "year": int(date[0]) if date and date[0].isdigit() else 0,
        "track_count": best.get("track-count") or 0,
        "release_group_id": group.get("id", ""),
        "is_compilation": "Compilation" in (group.get("secondary-types") or []),
    }


async def _musicbrainz_artwork(artist: str, title: str) -> str:
    """Fetch album artwork from MusicBrainz Cover Art Archive."""
    try:
        async with httpx.AsyncClient(timeout=3) as client:
            resp = await client.get(
                "https://musicbrainz.org/ws/2/recording",
                params={"query": f'"{title}" AND artist:"{artist}"', "limit": 5, "fmt": "json"},
                headers=_MB_HEADERS,
            )
        recordings = resp.json().get("recordings", [])
        for recording in recordings:
            releases = recording.get("releases", [])
            for release in releases:
                mbid = release.get("id", "")
                if mbid:
                    try:
                        art_resp = await client.get(
                            f"https://coverartarchive.org/release/{mbid}/front.json",
                            timeout=2,
                        )
                        if art_resp.status_code == 200:
                            data = art_resp.json()
                            images = data.get("images", [])
                            if images:
                                return images[0].get("image", "")
                    except Exception:
                        continue
        return ""
    except Exception:
        return ""


async def _itunes_artwork(artist: str, title: str, retries: int = 2) -> str:
    """Fetch album artwork from iTunes Search API with retries."""
    for attempt in range(retries):
        try:
            async with httpx.AsyncClient(timeout=3) as client:
                resp = await client.get(
                    "https://itunes.apple.com/search",
                    params={
                        "term": f"{artist} {title}",
                        "media": "music",
                        "limit": 1,
                    },
                )
            results = resp.json().get("results", [])
            if results:
                url = results[0].get("artworkUrl100", "")
                if url:
                    return url.replace("100x100bb", "500x500bb")
        except Exception:
            pass
        if attempt < retries - 1:
            await asyncio.sleep(0.3 * (2 ** attempt))
    return ""


async def enrich_images(tracks: list[dict]) -> list[dict]:
    """Fetch missing album art (iTunes first, MusicBrainz fallback) with shared client."""
    to_enrich = [t for t in tracks if not t.get("image")]
    if not to_enrich:
        return tracks

    sem = asyncio.Semaphore(8)

    async def _fetch_and_update(track: dict) -> None:
        async with sem:
            img = await _itunes_artwork(track["artist"], track["title"])
            if not img:
                img = await _musicbrainz_artwork(track["artist"], track["title"])
            if img:
                track["image"] = img

    await asyncio.gather(*[_fetch_and_update(t) for t in to_enrich], return_exceptions=True)
    return tracks


_MB_SEM = asyncio.Semaphore(1)
_MB_MIN_INTERVAL = 1.1  # MusicBrainz allows ~1 req/s for anonymous clients
_mb_last_call = 0.0


async def _musicbrainz_get(url: str, params: dict) -> dict:
    """Serialised, rate-limited MusicBrainz GET. Back-to-back calls get a 503,
    which silently drops the enrichment, so space them out and retry."""
    global _mb_last_call
    async with _MB_SEM:
        for attempt in range(3):
            wait = _MB_MIN_INTERVAL - (asyncio.get_event_loop().time() - _mb_last_call)
            if wait > 0:
                await asyncio.sleep(wait)
            try:
                async with httpx.AsyncClient(timeout=8) as client:
                    resp = await client.get(url, params=params, headers=_MB_HEADERS)
                _mb_last_call = asyncio.get_event_loop().time()
                if resp.status_code == 200:
                    return resp.json()
                if resp.status_code != 503:
                    return {}
            except Exception:
                _mb_last_call = asyncio.get_event_loop().time()
            await asyncio.sleep(1.0 * (attempt + 1))
    return {}


async def _musicbrainz_artist(mbid: str) -> dict:
    """Formation date, origin, and line-up for an artist, keyed by MusicBrainz ID."""
    if not mbid:
        return {}
    data = await _musicbrainz_get(
        f"https://musicbrainz.org/ws/2/artist/{mbid}",
        {"fmt": "json", "inc": "artist-rels+genres+url-rels"},
    )
    if not data:
        return {}

    life_span = data.get("life-span") or {}
    out: dict = {
        "type": data.get("type") or "",
        "country": data.get("country") or "",
        "began": (life_span.get("begin") or "")[:10],
        "ended": (life_span.get("end") or "")[:10],
    }
    area = data.get("area") or {}
    begin_area = data.get("begin-area") or {}
    out["origin"] = begin_area.get("name") or area.get("name") or ""

    # "member of band" relations point at the members when direction is backward
    # (we're the band) and at the bands when forward (we're a person). MusicBrainz
    # emits one relation per instrument and per stint, so dedupe by name.
    members: list[str] = []
    member_of: list[str] = []
    for rel in data.get("relations") or []:
        if not isinstance(rel, dict) or rel.get("type") != "member of band":
            continue
        name = (rel.get("artist") or {}).get("name")
        if not name:
            continue
        bucket = members if rel.get("direction") == "backward" else member_of
        if name not in bucket:
            bucket.append(name)
    out["members"] = members[:12]
    out["member_of"] = member_of[:12]
    out["name"] = data.get("name") or ""
    out["genres"] = _genre_names(data)
    out["wikidata"] = _wikidata_id(data)
    return out


def _top_genre(entity: dict) -> str:
    """Pick the highest-voted MusicBrainz genre. Counts separate real consensus
    ('trip hop', 20) from the long tail of one-off tags."""
    genres = [
        g for g in (entity.get("genres") or [])
        if isinstance(g, dict) and g.get("name")
    ]
    if not genres:
        return ""
    best = max(genres, key=lambda g: (g.get("count") or 0, g["name"]))
    return best["name"]


async def _mb_release_group_genre(artist: str, album: str) -> str:
    search = await _musicbrainz_get(
        "https://musicbrainz.org/ws/2/release-group",
        {"query": f'artist:"{artist}" AND releasegroup:"{album}"', "fmt": "json", "limit": 1},
    )
    groups = search.get("release-groups") or []
    if not groups:
        return ""
    detail = await _musicbrainz_get(
        f"https://musicbrainz.org/ws/2/release-group/{groups[0]['id']}",
        {"fmt": "json", "inc": "genres"},
    )
    return _top_genre(detail)


async def _mb_artist_genre(artist: str) -> str:
    search = await _musicbrainz_get(
        "https://musicbrainz.org/ws/2/artist",
        {"query": f'artist:"{artist}"', "fmt": "json", "limit": 1},
    )
    artists = search.get("artists") or []
    if not artists:
        return ""
    detail = await _musicbrainz_get(
        f"https://musicbrainz.org/ws/2/artist/{artists[0]['id']}",
        {"fmt": "json", "inc": "genres"},
    )
    return _top_genre(detail)


# Placeholder album used when a single is downloaded without album context —
# never worth a release-group search.
_PLACEHOLDER_ALBUMS = {"", "youtube", "unknown", "single", "singles"}


async def lookup_genre(artist: str, album: str | None) -> str:
    """Real musical genre for a track, from MusicBrainz. Album-level first, then
    artist-level for singles. Returns '' when MusicBrainz has no opinion."""
    artist = (artist or "").strip()
    if not artist:
        return ""
    album = (album or "").strip()

    key = f"genre:{artist.lower()}:{album.lower()}"
    cached = cache.json_get(key, 30 * 24 * 3600)
    if cached is not None:
        return cached.get("genre", "")

    genre = ""
    try:
        if album and album.lower() not in _PLACEHOLDER_ALBUMS:
            genre = await _mb_release_group_genre(artist, album)
        if not genre:
            genre = await _mb_artist_genre(artist)
    except Exception:
        return ""

    cache.json_set(key, {"genre": genre})
    return genre


_LB_LABS = "https://labs.api.listenbrainz.org"
_LB_SIMILARITY = "session_based_days_9000_session_300_contribution_5_threshold_15_limit_50_skip_30"
_OPEN_SEM = asyncio.Semaphore(8)
_MATCH_CACHE_TTL = 30 * 24 * 3600
_MIN_SEARCH_SCORE = 90


async def _open_get(url: str, params: dict | None = None):
    """Throttled GET against a public JSON API (ListenBrainz, Wikidata, Wikipedia).
    Returns parsed JSON, or {} on any failure."""
    async with _OPEN_SEM:
        for attempt in range(2):
            try:
                async with httpx.AsyncClient(timeout=10) as client:
                    resp = await client.get(url, params=params, headers=_MB_HEADERS)
                if resp.status_code == 200:
                    return resp.json()
                if resp.status_code not in (429, 502, 503):
                    return {}
            except Exception:
                pass
            await asyncio.sleep(0.5 * (attempt + 1))
    return {}


def _lucene(value: str) -> str:
    return value.replace("\\", " ").replace('"', " ").strip()


def _genre_names(entity: dict, limit: int = 8) -> list[str]:
    genres = [g for g in (entity.get("genres") or []) if isinstance(g, dict) and g.get("name")]
    genres.sort(key=lambda g: (-(g.get("count") or 0), g["name"]))
    return [g["name"] for g in genres][:limit]


def _wikidata_id(entity: dict) -> str:
    for rel in entity.get("relations") or []:
        if isinstance(rel, dict) and rel.get("type") == "wikidata":
            resource = (rel.get("url") or {}).get("resource", "")
            qid = resource.rstrip("/").rsplit("/", 1)[-1]
            if re.fullmatch(r"Q\d+", qid):
                return qid
    return ""


def _wiki_text(summary) -> str:
    if not isinstance(summary, dict) or summary.get("type") == "disambiguation":
        return ""
    return (summary.get("extract") or "").strip()


async def _wikipedia(wikidata_id: str) -> dict:
    """English Wikipedia lead paragraph and page URL for a Wikidata item."""
    if not wikidata_id:
        return {}
    entities = await _open_get("https://www.wikidata.org/w/api.php", {
        "action": "wbgetentities",
        "ids": wikidata_id,
        "props": "sitelinks",
        "sitefilter": "enwiki",
        "format": "json",
    })
    entity = (entities.get("entities") or {}).get(wikidata_id) or {}
    title = ((entity.get("sitelinks") or {}).get("enwiki") or {}).get("title")
    if not title:
        return {}
    summary = await _open_get(
        "https://en.wikipedia.org/api/rest_v1/page/summary/" + quote(title.replace(" ", "_"), safe="")
    )
    text = _wiki_text(summary)
    if not text:
        return {}
    page = ((summary.get("content_urls") or {}).get("desktop") or {}).get("page", "")
    return {"text": text, "url": page}


def _artist_credit_name(entity: dict, fallback: str) -> str:
    credit = entity.get("artist-credit") or []
    return (credit[0].get("name") if credit and isinstance(credit[0], dict) else "") or fallback


async def _find_artist(name: str) -> dict:
    """MusicBrainz ID and canonical name for an artist name; {} when no confident match."""
    key = f"mb-artist:{name.lower().strip()}"
    cached = cache.json_get(key, _MATCH_CACHE_TTL)
    if cached:
        return cached
    data = await _musicbrainz_get(
        "https://musicbrainz.org/ws/2/artist",
        {"query": f'artist:"{_lucene(name)}"', "fmt": "json", "limit": 5},
    )
    candidates = [
        a for a in data.get("artists") or []
        if a.get("id") and (a.get("score") or 0) >= _MIN_SEARCH_SCORE
    ]
    if not candidates:
        return {}
    exact = [a for a in candidates if (a.get("name") or "").casefold() == name.casefold().strip()]
    best = (exact or candidates)[0]
    match = {"mbid": best["id"], "name": best.get("name") or name}
    cache.json_set(key, match)
    return match


async def _similar_artists(mbid: str) -> list[dict]:
    data = await _open_get(f"{_LB_LABS}/similar-artists/json", {
        "artist_mbids": mbid,
        "algorithm": _LB_SIMILARITY,
    })
    return [a for a in data if isinstance(a, dict) and a.get("name")] if isinstance(data, list) else []


_MUSICIAN_RE = re.compile(
    r"\b(band|musician|singer|rapper|dj|producer|group|duo|trio|composer|songwriter|vocalist|"
    r"guitarist|bassist|drummer|pianist|saxophonist|rock|pop|hip hop|reggae|jazz|artist)\b",
    re.IGNORECASE,
)


async def _wikidata_artist(name: str) -> str:
    """Wikidata item for a musical act found by exact name. Needs no MusicBrainz
    round-trip, so bios still load when MusicBrainz is rate-limiting us."""
    data = await _open_get("https://www.wikidata.org/w/api.php", {
        "action": "wbsearchentities",
        "search": name,
        "language": "en",
        "type": "item",
        "limit": 7,
        "format": "json",
    })
    for hit in data.get("search") or [] if isinstance(data, dict) else []:
        same_name = (hit.get("label") or "").casefold() == name.casefold().strip()
        if same_name and _MUSICIAN_RE.search(hit.get("description") or ""):
            return hit.get("id", "")
    return ""


async def artist_info(artist: str) -> dict:
    """Biography, genres, line-up, and similar artists for an artist."""
    match = await _find_artist(artist)
    mbid = match.get("mbid", "")
    mb = await _musicbrainz_artist(mbid) if mbid else {}

    wikidata_id = mb.get("wikidata") or await _wikidata_artist(artist)
    wiki, similar = await asyncio.gather(
        _wikipedia(wikidata_id),
        _similar_artists(mbid) if mbid else _empty_list(),
    )
    if not (mb or wiki):
        return {}

    return {
        "name": mb.get("name") or match.get("name") or artist,
        "mbid": mbid if mb else "",
        "url": wiki.get("url") or (f"https://musicbrainz.org/artist/{mbid}" if mb else ""),
        "bio": wiki.get("text", ""),
        "tags": mb.get("genres", []),
        "similar": [{"name": s["name"], "url": ""} for s in similar[:8]],
        "type": mb.get("type", ""),
        "origin": mb.get("origin", ""),
        "country": mb.get("country", ""),
        "began": mb.get("began", ""),
        "ended": mb.get("ended", ""),
        "members": mb.get("members", []),
        "member_of": mb.get("member_of", []),
    }


async def _empty_list() -> list:
    return []


async def album_info(artist: str, album: str) -> dict:
    """Release notes and genres for an album."""
    search = await _musicbrainz_get(
        "https://musicbrainz.org/ws/2/release-group",
        {"query": f'releasegroup:"{_lucene(album)}" AND artist:"{_lucene(artist)}"', "fmt": "json", "limit": 5},
    )
    target = albums.norm_album(album)
    groups = [
        g for g in search.get("release-groups") or []
        if g.get("id") and (g.get("score") or 0) >= _MIN_SEARCH_SCORE
    ]
    if not groups:
        return {}
    best = next((g for g in groups if albums.norm_album(g.get("title", "")) == target), groups[0])

    detail = await _musicbrainz_get(
        f"https://musicbrainz.org/ws/2/release-group/{best['id']}",
        {"fmt": "json", "inc": "genres+url-rels"},
    )
    wiki = await _wikipedia(_wikidata_id(detail))
    return {
        "name": best.get("title") or album,
        "artist": _artist_credit_name(best, artist),
        "mbid": best["id"],
        "url": wiki.get("url") or f"https://musicbrainz.org/release-group/{best['id']}",
        "wiki": wiki.get("text", ""),
        "tags": _genre_names(detail),
    }


async def album_tracks(artist: str, album: str) -> list[dict]:
    """Tracks in album order from MusicBrainz. Each dict has 'title' and 'rank'."""
    data = await _musicbrainz_get(
        "https://musicbrainz.org/ws/2/release",
        {"query": f'release:"{_lucene(album)}" AND artist:"{_lucene(artist)}"', "fmt": "json", "limit": 5},
    )
    target = albums.norm_album(album)
    releases = [r for r in data.get("releases") or [] if r.get("id")]
    releases = [r for r in releases if albums.norm_album(r.get("title", "")) == target]
    if not releases:
        return []
    best = max(releases, key=lambda r: r.get("score") or 0)

    release = await _musicbrainz_get(
        f"https://musicbrainz.org/ws/2/release/{best['id']}",
        {"inc": "recordings", "fmt": "json"},
    )
    tracks = []
    for medium in release.get("media") or []:
        offset = (medium.get("position") or 1) - 1
        for t in medium.get("tracks") or []:
            tracks.append({"title": t.get("title", ""), "rank": (t.get("position") or 0) + offset * 1000})
    return tracks


def _cover_url(release_mbid, caa_id) -> str:
    if not release_mbid or not caa_id:
        return ""
    return f"https://coverartarchive.org/release/{release_mbid}/{caa_id}-250.jpg"


def _normalised(items: list[dict], limit: int) -> list[dict]:
    top = max((i["score"] for i in items), default=0) or 1
    return [{**i, "score": i["score"] / top} for i in items[:limit]]


_TOPIC_SUFFIX_RE = re.compile(r"\s*-\s*topic\s*$", re.IGNORECASE)


async def _search_recordings(query: str, artist: str) -> list[str]:
    results = await _open_get(f"{_LB_LABS}/recording-search/json", {"query": query})
    return [
        r["recording_mbid"] for r in (results if isinstance(results, list) else [])
        if r.get("recording_mbid") and (r.get("artist_credit_name") or "").casefold() == artist.casefold()
    ]


async def _similar_recordings(recording: str) -> list[dict]:
    data = await _open_get(f"{_LB_LABS}/similar-recordings/json", {
        "recording_mbids": recording,
        "algorithm": _LB_SIMILARITY,
    })
    return [
        {
            "artist": r["artist_credit_name"],
            "title": r["recording_name"],
            "image": _cover_url(r.get("caa_release_mbid"), r.get("caa_id")),
            "score": float(r.get("score") or 0),
        }
        for r in (data if isinstance(data, list) else [])
        if r.get("recording_name") and r.get("artist_credit_name")
    ]


_SEED_CANDIDATES = 4
_NEIGHBOUR_ARTISTS = 5
_TRACKS_PER_NEIGHBOUR = 2
_PARENS_RE = re.compile(r"\s*[\(\[].*?[\)\]]")


def _seed_variants(artist: str, title: str) -> list[tuple[str, str]]:
    """The seed as given, then as 'Artist - Title' split out of an uploader's title."""
    artist = _TOPIC_SUFFIX_RE.sub("", artist).strip()
    variants = [(artist, title)]
    left, sep, right = title.partition(" - ")
    if sep and left.strip() and right.strip():
        variants.append((left.strip(), right.strip()))
    return variants


async def _recording_artist(recording: str) -> str:
    data = await _open_get("https://api.listenbrainz.org/1/metadata/recording/", {
        "recording_mbids": recording,
        "inc": "artist",
    })
    artists = ((data.get(recording) or {}).get("artist") or {}).get("artists") if isinstance(data, dict) else None
    return (artists[0].get("artist_mbid") or "") if artists else ""


async def _artist_tracks(name: str, score: float) -> list[dict]:
    key = f"lb-artist-tracks:{name.lower().strip()}"
    cached = cache.json_get(key, _MATCH_CACHE_TTL)
    if cached is None:
        results = await _open_get(f"{_LB_LABS}/recording-search/json", {"query": name})
        cached = [
            {"artist": r["artist_credit_name"], "title": r["recording_name"], "image": ""}
            for r in (results if isinstance(results, list) else [])
            if r.get("recording_name") and (r.get("artist_credit_name") or "").casefold() == name.casefold()
        ][:_TRACKS_PER_NEIGHBOUR]
        if cached:
            cache.json_set(key, cached)
    return [{**t, "score": score} for t in cached]


async def _similar_via_artist(candidates: list[str], limit: int) -> list[dict]:
    for recording in candidates[:1]:
        mbid = await _recording_artist(recording)
        if not mbid:
            continue
        neighbours = (await _similar_artists(mbid))[:_NEIGHBOUR_ARTISTS]
        nested = await asyncio.gather(
            *[_artist_tracks(n["name"], float(n.get("score") or 0)) for n in neighbours],
            return_exceptions=True,
        )
        return _normalised([t for r in nested if isinstance(r, list) for t in r], limit)
    return []


async def _similar_from(artist: str, title: str, limit: int) -> list[dict]:
    key = f"lb-recording:{artist.lower()}:{title.lower().strip()}"
    cached = cache.json_get(key, _MATCH_CACHE_TTL)
    candidates = [cached["mbid"]] if cached and cached.get("mbid") else []
    if not candidates:
        found = await _search_recordings(f"{_PARENS_RE.sub('', title).strip()} {artist}", artist)
        if len(found) < _SEED_CANDIDATES:
            found += await _search_recordings(artist, artist)
        candidates = list(dict.fromkeys(found))[:_SEED_CANDIDATES]

    for recording in candidates:
        similar = await _similar_recordings(recording)
        if similar:
            cache.json_set(key, {"mbid": recording})
            return _normalised(similar, limit)
    return await _similar_via_artist(candidates, limit)


_SIMILAR_TTL = 7 * 24 * 3600
_CACHED_TRACKS = 100


async def similar_tracks(artist: str, title: str, limit: int = 10) -> list[dict]:
    """Tracks similar to the seed, from ListenBrainz data only (never MusicBrainz,
    so it isn't rate-limited). Per-recording listening-session similarity first;
    niche recordings often lack it, so fall back to similar artists' recordings."""
    key = f"lb-similar:{artist.lower().strip()}:{title.lower().strip()}"
    cached = cache.json_get(key, _SIMILAR_TTL)
    if cached is not None:
        return cached[:limit]
    for seed_artist, seed_title in _seed_variants(artist, title):
        similar = await _similar_from(seed_artist, seed_title, _CACHED_TRACKS)
        if similar:
            cache.json_set(key, similar)
            return similar[:limit]
    return []
