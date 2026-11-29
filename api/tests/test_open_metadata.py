import pytest

from services import cache, discovery

RADIOHEAD = "a74b1b7f-71a5-4011-9441-d0b5e4122711"
NIRVANA = "5b11f4ce-a62d-471e-81fc-a69a8278c7da"


@pytest.fixture(autouse=True)
def isolated_cache(tmp_path, monkeypatch):
    monkeypatch.setattr(cache, "_JSON_DIR", str(tmp_path / "json_cache"))
    monkeypatch.setattr(cache, "_store", {})


def fake_http(monkeypatch, mb=None, other=None):
    mb = mb or {}
    other = other or {}
    calls = {"mb": [], "other": []}

    async def mb_get(url, params):
        calls["mb"].append((url, params))
        for fragment, payload in mb.items():
            if fragment in url:
                return payload(params) if callable(payload) else payload
        return {}

    async def open_get(url, params=None):
        calls["other"].append((url, params))
        for fragment, payload in other.items():
            if fragment in url:
                return payload(params) if callable(payload) else payload
        return {}

    monkeypatch.setattr(discovery, "_musicbrainz_get", mb_get)
    monkeypatch.setattr(discovery, "_open_get", open_get)
    return calls


def test_lastfm_key_is_no_longer_shipped():
    assert not hasattr(discovery, "LASTFM_KEY")
    assert not hasattr(discovery, "_LK")


async def test_album_tracks_come_from_the_best_matching_musicbrainz_release(monkeypatch):
    fake_http(monkeypatch, mb={
        "/release/rel-1": {"media": [
            {"position": 1, "tracks": [{"position": 1, "title": "Airbag"}, {"position": 2, "title": "Paranoid Android"}]},
            {"position": 2, "tracks": [{"position": 1, "title": "Bonus"}]},
        ]},
        "/release": {"releases": [
            {"id": "rel-0", "title": "OK Computer OKNOTOK", "score": 100, "artist-credit": [{"name": "Radiohead"}]},
            {"id": "rel-1", "title": "OK Computer", "score": 100, "artist-credit": [{"name": "Radiohead"}]},
        ]},
    })

    tracks = await discovery.album_tracks("Radiohead", "OK Computer")

    assert tracks == [
        {"title": "Airbag", "rank": 1},
        {"title": "Paranoid Android", "rank": 2},
        {"title": "Bonus", "rank": 1001},
    ]


async def test_album_tracks_empty_when_musicbrainz_has_no_release(monkeypatch):
    fake_http(monkeypatch, mb={"/release": {"releases": []}})

    assert await discovery.album_tracks("Nobody", "Nothing") == []


def artist_fixtures():
    return dict(
        mb={
            f"/artist/{RADIOHEAD}": {
                "id": RADIOHEAD,
                "name": "Radiohead",
                "type": "Group",
                "country": "GB",
                "life-span": {"begin": "1985", "end": None},
                "begin-area": {"name": "Abingdon"},
                "genres": [
                    {"name": "art pop", "count": 3},
                    {"name": "alternative rock", "count": 43},
                    {"name": "ambient pop", "count": 1},
                ],
                "relations": [
                    {"type": "wikidata", "url": {"resource": "https://www.wikidata.org/wiki/Q44190"}},
                    {"type": "member of band", "direction": "backward", "artist": {"name": "Thom Yorke"}},
                ],
            },
            "/artist": {"artists": [
                {"id": "wrong", "name": "Radiohead Tribute", "score": 100},
                {"id": RADIOHEAD, "name": "Radiohead", "score": 100},
            ]},
        },
        other={
            "wikidata.org/w/api.php": {"entities": {"Q44190": {"sitelinks": {"enwiki": {"title": "Radiohead"}}}}},
            "wikipedia.org/api/rest_v1/page/summary/Radiohead": {
                "extract": "Radiohead are an English rock band formed in Abingdon.",
                "content_urls": {"desktop": {"page": "https://en.wikipedia.org/wiki/Radiohead"}},
            },
            "similar-artists": [
                {"artist_mbid": NIRVANA, "name": "Nirvana", "score": 11782},
                {"artist_mbid": "x", "name": "Muse", "score": 10817},
            ],
        },
    )


async def test_artist_info_combines_musicbrainz_wikipedia_and_listenbrainz(monkeypatch):
    fake_http(monkeypatch, **artist_fixtures())

    info = await discovery.artist_info("Radiohead")

    assert info["name"] == "Radiohead"
    assert info["mbid"] == RADIOHEAD
    assert info["bio"] == "Radiohead are an English rock band formed in Abingdon."
    assert info["url"] == "https://en.wikipedia.org/wiki/Radiohead"
    assert info["tags"] == ["alternative rock", "art pop", "ambient pop"]
    assert info["similar"] == [{"name": "Nirvana", "url": ""}, {"name": "Muse", "url": ""}]
    assert (info["type"], info["origin"], info["country"], info["began"]) == ("Group", "Abingdon", "GB", "1985")
    assert info["members"] == ["Thom Yorke"]


async def test_artist_info_without_wikipedia_still_links_to_musicbrainz(monkeypatch):
    fixtures = artist_fixtures()
    fixtures["other"].pop("wikidata.org/w/api.php")
    fake_http(monkeypatch, **fixtures)

    info = await discovery.artist_info("Radiohead")

    assert info["bio"] == ""
    assert info["url"] == f"https://musicbrainz.org/artist/{RADIOHEAD}"
    assert info["tags"][0] == "alternative rock"


def wikidata_search(results):
    entities = {"entities": {"Q1": {"sitelinks": {"enwiki": {"title": "Mad Professor"}}}}}
    return lambda p: {"search": results} if p["action"] == "wbsearchentities" else entities


MAD_PROFESSOR_SUMMARY = {
    "extract": "Neil Fraser, known as Mad Professor, is a Guyanese-born dub producer.",
    "content_urls": {"desktop": {"page": "https://en.wikipedia.org/wiki/Mad_Professor"}},
}


async def test_artist_bio_survives_musicbrainz_being_down(monkeypatch):
    fake_http(monkeypatch, other={
        "wikidata.org/w/api.php": wikidata_search([
            {"id": "Q1", "label": "Mad Professor", "description": "British dub musician and producer"},
        ]),
        "page/summary/Mad_Professor": MAD_PROFESSOR_SUMMARY,
    })

    info = await discovery.artist_info("Mad Professor")

    assert info["bio"].startswith("Neil Fraser")
    assert info["url"] == "https://en.wikipedia.org/wiki/Mad_Professor"
    assert info["name"] == "Mad Professor"
    assert info["tags"] == [] and info["similar"] == []


async def test_wikidata_search_ignores_non_musical_entities(monkeypatch):
    fake_http(monkeypatch, other={
        "wikidata.org/w/api.php": wikidata_search([
            {"id": "Q9", "label": "Mad Professor", "description": "fictional character in a comic"},
        ]),
        "page/summary": MAD_PROFESSOR_SUMMARY,
    })

    assert await discovery.artist_info("Mad Professor") == {}


async def test_wikidata_search_ignores_entities_with_a_different_name(monkeypatch):
    fake_http(monkeypatch, other={
        "wikidata.org/w/api.php": wikidata_search([
            {"id": "Q9", "label": "Mad Professors", "description": "American rock band"},
        ]),
        "page/summary": MAD_PROFESSOR_SUMMARY,
    })

    assert await discovery.artist_info("Mad Professor") == {}


async def test_artist_info_empty_when_musicbrainz_does_not_know_the_artist(monkeypatch):
    fake_http(monkeypatch, mb={"/artist": {"artists": []}})

    assert await discovery.artist_info("Zzyzx Unknown") == {}


async def test_artist_info_does_not_pick_a_different_artist_with_a_low_score(monkeypatch):
    fake_http(monkeypatch, mb={"/artist": {"artists": [{"id": "x", "name": "Totally Else", "score": 40}]}})

    assert await discovery.artist_info("Radiohead") == {}


async def test_album_info_has_wikipedia_summary_and_genres(monkeypatch):
    rg = "rg-1"
    fake_http(
        monkeypatch,
        mb={
            f"/release-group/{rg}": {
                "id": rg,
                "title": "OK Computer",
                "genres": [{"name": "alternative rock", "count": 20}, {"name": "art rock", "count": 5}],
                "relations": [{"type": "wikidata", "url": {"resource": "https://www.wikidata.org/wiki/Q187"}}],
            },
            "/release-group": {"release-groups": [
                {"id": rg, "title": "OK Computer", "score": 100, "artist-credit": [{"name": "Radiohead"}]},
            ]},
        },
        other={
            "wikidata.org/w/api.php": {"entities": {"Q187": {"sitelinks": {"enwiki": {"title": "OK Computer"}}}}},
            "page/summary/OK_Computer": {
                "extract": "OK Computer is the third studio album by Radiohead.",
                "content_urls": {"desktop": {"page": "https://en.wikipedia.org/wiki/OK_Computer"}},
            },
        },
    )

    info = await discovery.album_info("Radiohead", "OK Computer")

    assert info["wiki"] == "OK Computer is the third studio album by Radiohead."
    assert info["tags"] == ["alternative rock", "art rock"]
    assert info["url"] == "https://en.wikipedia.org/wiki/OK_Computer"
    assert info["artist"] == "Radiohead"


async def test_album_info_empty_when_musicbrainz_has_no_release_group(monkeypatch):
    fake_http(monkeypatch, mb={"/release-group": {"release-groups": []}})

    assert await discovery.album_info("Nobody", "Nothing") == {}


async def test_similar_tracks_normalise_scores_and_carry_cover_art(monkeypatch):
    fake_http(monkeypatch, other={
        "recording-search": [
            {"recording_mbid": "rec-1", "recording_name": "Karma Police", "artist_credit_name": "Radiohead"},
        ],
        "similar-recordings": [
            {"recording_name": "Take On Me", "artist_credit_name": "a-ha", "score": 1000,
             "caa_id": 13015069966, "caa_release_mbid": "rel-a"},
            {"recording_name": "Africa", "artist_credit_name": "Toto", "score": 500,
             "caa_id": None, "caa_release_mbid": None},
        ],
    })

    tracks = await discovery.similar_tracks("Radiohead", "Karma Police", limit=10)

    assert tracks == [
        {"artist": "a-ha", "title": "Take On Me", "score": 1.0,
         "image": "https://coverartarchive.org/release/rel-a/13015069966-250.jpg"},
        {"artist": "Toto", "title": "Africa", "score": 0.5, "image": ""},
    ]


async def test_similar_tracks_requests_only_the_asked_limit(monkeypatch):
    calls = fake_http(monkeypatch, other={
        "recording-search": [{"recording_mbid": "rec-1", "recording_name": "Karma Police", "artist_credit_name": "Radiohead"}],
        "similar-recordings": [
            {"recording_name": f"T{i}", "artist_credit_name": "A", "score": 100 - i} for i in range(20)
        ],
    })

    tracks = await discovery.similar_tracks("Radiohead", "Karma Police", limit=5)

    assert len(tracks) == 5


def recording_search(by_query):
    return lambda p: by_query.get(p["query"], [])


SIMILAR = [{"recording_name": "Lithium", "artist_credit_name": "Nirvana", "score": 10}]


async def test_unknown_track_is_seeded_from_the_artists_best_known_recording(monkeypatch):
    calls = fake_http(monkeypatch, other={
        "recording-search": recording_search({
            "Zulu Hut Mad Professor": [],
            "Mad Professor": [{"recording_mbid": "rec-mp", "artist_credit_name": "Mad Professor"}],
        }),
        "similar-recordings": lambda p: SIMILAR if p["recording_mbids"] == "rec-mp" else [],
    })

    tracks = await discovery.similar_tracks("Mad Professor", "Zulu Hut", limit=10)

    assert [(t["artist"], t["title"]) for t in tracks] == [("Nirvana", "Lithium")]
    assert calls["mb"] == []


async def test_youtube_topic_suffix_is_ignored_when_matching_the_artist(monkeypatch):
    fake_http(monkeypatch, other={
        "recording-search": recording_search({
            "Rydeen Yellow Magic Orchestra": [{"recording_mbid": "rec-y", "artist_credit_name": "Yellow Magic Orchestra"}],
        }),
        "similar-recordings": SIMILAR,
    })

    tracks = await discovery.similar_tracks("Yellow Magic Orchestra - Topic", "Rydeen")

    assert len(tracks) == 1


async def test_next_recording_is_tried_when_the_first_has_no_similarity_data(monkeypatch):
    fake_http(monkeypatch, other={
        "recording-search": [
            {"recording_mbid": "rec-empty", "artist_credit_name": "Orbital"},
            {"recording_mbid": "rec-good", "artist_credit_name": "Orbital"},
        ],
        "similar-recordings": lambda p: SIMILAR if p["recording_mbids"] == "rec-good" else [],
    })

    tracks = await discovery.similar_tracks("Orbital", "Halcyon")

    assert [t["title"] for t in tracks] == ["Lithium"]


def metadata(artist_mbid):
    return lambda p: {p["recording_mbids"]: {"artist": {"artists": [{"artist_mbid": artist_mbid, "name": "x"}]}}}


def artist_path_http(monkeypatch, extra_search=None):
    searches = {
        "Chemistry Scientist": [],
        "Scientist": [{"recording_mbid": "rec-sci", "artist_credit_name": "Scientist"}],
        "King Tubby": [
            {"recording_mbid": "t1", "recording_name": "Dub Fi Gwan", "artist_credit_name": "King Tubby", "release_mbid": "r1"},
            {"recording_mbid": "t2", "recording_name": "Sufferer's Dub", "artist_credit_name": "King Tubby"},
            {"recording_mbid": "t3", "recording_name": "Third", "artist_credit_name": "King Tubby"},
            {"recording_mbid": "x1", "recording_name": "Tubby Cover", "artist_credit_name": "Someone Else"},
        ],
        "Lee Perry": [{"recording_mbid": "p1", "recording_name": "Blackboard Jungle", "artist_credit_name": "Lee Perry"}],
        **(extra_search or {}),
    }
    return fake_http(monkeypatch, other={
        "recording-search": recording_search(searches),
        "similar-recordings": [],
        "metadata/recording": metadata("sci-mbid"),
        "similar-artists": [
            {"artist_mbid": "kt", "name": "King Tubby", "score": 200},
            {"artist_mbid": "lp", "name": "Lee Perry", "score": 100},
        ],
    })


async def test_artist_similarity_is_the_fallback_when_no_recording_has_similarity_data(monkeypatch):
    artist_path_http(monkeypatch)

    tracks = await discovery.similar_tracks("Scientist", "Chemistry", limit=10)

    assert [(t["artist"], t["title"], t["score"]) for t in tracks] == [
        ("King Tubby", "Dub Fi Gwan", 1.0),
        ("King Tubby", "Sufferer's Dub", 1.0),
        ("Lee Perry", "Blackboard Jungle", 0.5),
    ]


async def test_artist_fallback_never_touches_musicbrainz(monkeypatch):
    calls = artist_path_http(monkeypatch)

    await discovery.similar_tracks("Scientist", "Chemistry", limit=10)

    assert calls["mb"] == []


async def test_title_with_an_embedded_artist_is_split_when_the_uploader_is_unknown(monkeypatch):
    fake_http(monkeypatch, other={
        "recording-search": recording_search({
            "Freedom Jazz Dance Miles Davis": [{"recording_mbid": "rec-md", "artist_credit_name": "Miles Davis"}],
        }),
        "similar-recordings": SIMILAR,
    })

    tracks = await discovery.similar_tracks("PerryCoxPF93", "Miles Davis - Freedom Jazz Dance")

    assert [t["title"] for t in tracks] == ["Lithium"]


async def test_parenthetical_edition_notes_are_left_out_of_the_title_query(monkeypatch):
    fake_http(monkeypatch, other={
        "recording-search": recording_search({
            "Sweet And Lovely Thelonious Monk": [{"recording_mbid": "rec-m", "artist_credit_name": "Thelonious Monk"}],
        }),
        "similar-recordings": SIMILAR,
    })

    tracks = await discovery.similar_tracks("Thelonious Monk", "Sweet And Lovely (Take 2)")

    assert len(tracks) == 1


async def test_repeat_seeds_are_served_from_cache_without_network(monkeypatch):
    calls = fake_http(monkeypatch, other={
        "recording-search": [{"recording_mbid": "rec-1", "artist_credit_name": "Radiohead"}],
        "similar-recordings": SIMILAR,
    })
    first = await discovery.similar_tracks("Radiohead", "Karma Police", limit=10)
    before = len(calls["other"])

    second = await discovery.similar_tracks("Radiohead", "Karma Police", limit=10)

    assert second == first and len(calls["other"]) == before


async def test_cached_seed_respects_a_smaller_limit(monkeypatch):
    fake_http(monkeypatch, other={
        "recording-search": [{"recording_mbid": "rec-1", "artist_credit_name": "Radiohead"}],
        "similar-recordings": [
            {"recording_name": f"T{i}", "artist_credit_name": "A", "score": 100 - i} for i in range(20)
        ],
    })
    await discovery.similar_tracks("Radiohead", "Karma Police", limit=50)

    assert len(await discovery.similar_tracks("Radiohead", "Karma Police", limit=5)) == 5


async def test_recordings_by_a_different_artist_never_seed(monkeypatch):
    fake_http(monkeypatch, other={
        "recording-search": [{"recording_mbid": "rec-x", "artist_credit_name": "Somebody Else"}],
        "similar-recordings": SIMILAR,
    })

    assert await discovery.similar_tracks("Mad Professor", "Zulu Hut") == []


async def test_similar_tracks_empty_when_nothing_is_known(monkeypatch):
    fake_http(monkeypatch, other={"recording-search": []})

    assert await discovery.similar_tracks("Nobody", "Nothing") == []


def test_wikipedia_extract_is_plain_text_and_trimmed():
    assert discovery._wiki_text({"extract": "  Plain.  "}) == "Plain."
    assert discovery._wiki_text({}) == ""
    assert discovery._wiki_text({"type": "disambiguation", "extract": "X may refer to:"}) == ""
