from services import youtube


def test_topic_albums_carry_resolved_artist_name_not_the_search_text(monkeypatch):
    artist_data = {
        "name": "Radiohead",
        "albums": {"results": [{"title": "OK Computer", "playlistId": "PL1"}]},
        "singles": {"results": []},
    }
    monkeypatch.setattr(youtube, "_find_artist", lambda q: artist_data)

    results = youtube.get_artist_topic_albums("radiohed", quick=True)

    assert [a.artist for a in results] == ["Radiohead"]
