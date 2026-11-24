import pytest
from mutagen import File

from services import tagger

MP3_BYTES = (b"\xff\xfb\x90\x00" + b"\x00" * 413) * 20


@pytest.fixture
def music(tmp_path, monkeypatch):
    root = tmp_path / "music"
    root.mkdir()
    monkeypatch.setattr(tagger, "MUSIC_DIR", str(root))
    return root


@pytest.fixture
def outside(tmp_path):
    path = tmp_path / "outside.mp3"
    path.write_bytes(MP3_BYTES)
    return path


def make_track(directory, name="a.mp3"):
    path = directory / name
    path.write_bytes(MP3_BYTES)
    return path


def title_of(path):
    return (File(str(path), easy=True).get("title") or [None])[0]


def test_delete_removes_an_audio_file_inside_the_music_dir(music):
    track = make_track(music)

    deleted, errors = tagger.delete_tracks([str(track)])

    assert (deleted, errors) == (1, [])
    assert not track.exists()


def test_delete_refuses_a_file_outside_the_music_dir(music, outside):
    deleted, errors = tagger.delete_tracks([str(outside)])

    assert deleted == 0
    assert errors == [f"Path outside music dir: {outside}"]
    assert outside.exists()


def test_delete_refuses_dotdot_traversal(music, outside):
    sneaky = music / ".." / outside.name

    deleted, errors = tagger.delete_tracks([str(sneaky)])

    assert deleted == 0
    assert outside.exists()


def test_delete_refuses_a_sibling_dir_sharing_the_music_dir_prefix(music, tmp_path):
    sibling = tmp_path / "music-evil"
    sibling.mkdir()
    victim = make_track(sibling)

    deleted, _ = tagger.delete_tracks([str(victim)])

    assert deleted == 0
    assert victim.exists()


def test_delete_refuses_a_symlink_escaping_the_music_dir(music, outside):
    link = music / "link.mp3"
    link.symlink_to(outside)

    deleted, _ = tagger.delete_tracks([str(link)])

    assert deleted == 0
    assert outside.exists()


def test_delete_refuses_non_audio_files(music):
    doc = music / "notes.txt"
    doc.write_text("keep me")

    deleted, errors = tagger.delete_tracks([str(doc)])

    assert deleted == 0
    assert errors == [f"Not an audio file: {doc}"]
    assert doc.exists()


def test_delete_reports_a_missing_file(music):
    ghost = music / "ghost.mp3"

    deleted, errors = tagger.delete_tracks([str(ghost)])

    assert (deleted, errors) == (0, [f"File not found: {ghost}"])


def test_delete_continues_past_a_refused_path(music, outside):
    track = make_track(music)

    deleted, errors = tagger.delete_tracks([str(outside), str(track)])

    assert deleted == 1
    assert len(errors) == 1
    assert outside.exists() and not track.exists()


def test_read_tags_refuses_a_file_outside_the_music_dir(music, outside):
    assert tagger.read_tags_for_path(str(outside)) is None


def test_read_tags_refuses_a_symlink_escaping_the_music_dir(music, outside):
    link = music / "link.mp3"
    link.symlink_to(outside)

    assert tagger.read_tags_for_path(str(link)) is None


def test_read_tags_refuses_non_audio_extensions(music):
    doc = music / "notes.txt"
    doc.write_bytes(MP3_BYTES)

    assert tagger.read_tags_for_path(str(doc)) is None


def test_read_tags_returns_none_for_a_missing_file(music):
    assert tagger.read_tags_for_path(str(music / "ghost.mp3")) is None


def test_read_tags_returns_the_written_tags(music):
    track = make_track(music)
    tagger.write_tags([str(track)], {"title": "Song", "artist": "Band", "tracknumber": "3/12", "year": "1999-05-01"})

    tags = tagger.read_tags_for_path(str(track))

    assert (tags["title"], tags["artist"], tags["tracknumber"], tags["year"]) == ("Song", "Band", "3", "1999")
    assert tags["file_path"] == str(track.resolve())


def test_write_tags_refuses_a_file_outside_the_music_dir(music, outside):
    updated, errors = tagger.write_tags([str(outside)], {"title": "pwned"})

    assert updated == 0
    assert errors == [f"Path outside music dir: {outside}"]
    assert title_of(outside) is None


def test_write_tags_refuses_a_symlink_escaping_the_music_dir(music, outside):
    link = music / "link.mp3"
    link.symlink_to(outside)

    updated, _ = tagger.write_tags([str(link)], {"title": "pwned"})

    assert updated == 0
    assert title_of(outside) is None


def test_write_tags_reports_a_missing_file(music):
    ghost = music / "ghost.mp3"

    updated, errors = tagger.write_tags([str(ghost)], {"title": "x"})

    assert (updated, errors) == (0, [f"File not found: {ghost}"])


@pytest.mark.parametrize(
    "field,key",
    [
        ("title", "title"),
        ("artist", "artist"),
        ("albumartist", "albumartist"),
        ("album", "album"),
        ("genre", "genre"),
        ("year", "date"),
        ("tracknumber", "tracknumber"),
        ("discnumber", "discnumber"),
        ("release_mbid", "musicbrainz_albumid"),
        ("release_group_mbid", "musicbrainz_releasegroupid"),
        ("compilation", "compilation"),
    ],
)
def test_write_tags_writes_each_field_to_its_tag(music, field, key):
    track = make_track(music)
    value = {"year": "1999", "genre": "Shoegaze"}.get(field, "1")

    updated, errors = tagger.write_tags([str(track)], {field: value})

    assert (updated, errors) == (1, [])
    assert File(str(track), easy=True)[key] == [value]


def test_write_tags_skips_empty_values(music):
    track = make_track(music)
    tagger.write_tags([str(track)], {"title": "Keep"})

    tagger.write_tags([str(track)], {"title": "", "artist": ""})

    audio = File(str(track), easy=True)
    assert audio["title"] == ["Keep"]
    assert "artist" not in audio


@pytest.mark.parametrize(
    "field,key",
    [
        ("release_mbid", "musicbrainz_albumid"),
        ("release_group_mbid", "musicbrainz_releasegroupid"),
        ("compilation", "compilation"),
        ("genre", "genre"),
    ],
)
def test_write_tags_clears_the_named_field(music, field, key):
    track = make_track(music)
    tagger.write_tags(
        [str(track)],
        {"release_mbid": "a", "release_group_mbid": "b", "compilation": "1", "genre": "Rock"},
    )

    tagger.write_tags([str(track)], {}, clear=[field])

    audio = File(str(track), easy=True)
    assert key not in audio
    assert len([k for k in audio.keys()]) == 3


def test_write_tags_ignores_unknown_clear_fields(music):
    track = make_track(music)
    tagger.write_tags([str(track)], {"title": "Keep"})

    tagger.write_tags([str(track)], {}, clear=["title"])

    assert title_of(track) == "Keep"


def test_write_tags_reports_unopenable_files(music):
    junk = music / "junk.txt"
    junk.write_bytes(b"not audio")

    updated, errors = tagger.write_tags([str(junk)], {"title": "x"})

    assert updated == 0
    assert len(errors) == 1


def test_list_tracks_returns_newest_first_and_honours_the_limit(music):
    import os

    old = make_track(music, "old.mp3")
    new = make_track(music, "new.mp3")
    os.utime(old, (1, 1))
    os.utime(new, (2_000_000_000, 2_000_000_000))
    make_track(music, "skip.txt")

    assert [t["file_path"] for t in tagger.list_tracks()] == [str(new), str(old)]
    assert [t["file_path"] for t in tagger.list_tracks(limit=1)] == [str(new)]


def test_delete_counts_every_file_removed(music):
    tracks = [make_track(music, f"{n}.mp3") for n in "abc"]

    deleted, errors = tagger.delete_tracks([str(t) for t in tracks])

    assert (deleted, errors) == (3, [])


def test_delete_keeps_going_after_a_missing_file(music):
    track = make_track(music)

    deleted, errors = tagger.delete_tracks([str(music / "ghost.mp3"), str(track)])

    assert deleted == 1 and len(errors) == 1
    assert not track.exists()


def test_delete_keeps_going_after_a_non_audio_file(music):
    doc = music / "notes.txt"
    doc.write_text("x")
    track = make_track(music)

    deleted, errors = tagger.delete_tracks([str(doc), str(track)])

    assert deleted == 1 and len(errors) == 1
    assert doc.exists() and not track.exists()


def test_delete_reports_a_failed_unlink_and_keeps_going(music, monkeypatch):
    from pathlib import Path

    stuck, ok = make_track(music, "stuck.mp3"), make_track(music, "ok.mp3")
    real_unlink = Path.unlink

    def flaky(self, *a, **k):
        if self.name == "stuck.mp3":
            raise PermissionError("denied")
        return real_unlink(self, *a, **k)

    monkeypatch.setattr(Path, "unlink", flaky)

    deleted, errors = tagger.delete_tracks([str(stuck), str(ok)])

    assert deleted == 1
    assert errors == ["stuck.mp3: denied"]


def test_write_counts_every_file_updated(music):
    tracks = [make_track(music, f"{n}.mp3") for n in "abc"]

    updated, errors = tagger.write_tags([str(t) for t in tracks], {"title": "T"})

    assert (updated, errors) == (3, [])


def test_write_keeps_going_after_a_refused_path(music, outside):
    track = make_track(music)

    updated, errors = tagger.write_tags([str(outside), str(track)], {"title": "T"})

    assert updated == 1 and len(errors) == 1
    assert title_of(track) == "T"


def test_write_keeps_going_after_a_missing_file(music):
    track = make_track(music)

    updated, errors = tagger.write_tags([str(music / "ghost.mp3"), str(track)], {"title": "T"})

    assert updated == 1 and len(errors) == 1
    assert title_of(track) == "T"


def test_write_keeps_going_after_an_unopenable_file(music):
    junk = music / "junk.txt"
    junk.write_bytes(b"not audio")
    track = make_track(music)

    updated, errors = tagger.write_tags([str(junk), str(track)], {"title": "T"})

    assert updated == 1
    assert errors == [f"Could not open: {junk}"]
    assert title_of(track) == "T"


def test_write_reports_a_failed_save_and_keeps_going(music, monkeypatch):
    from mutagen.mp3 import EasyMP3

    bad, ok = make_track(music, "bad.mp3"), make_track(music, "ok.mp3")
    real_save = EasyMP3.save

    def flaky(self, *a, **k):
        if "bad.mp3" in str(self.filename):
            raise OSError("disk full")
        return real_save(self, *a, **k)

    monkeypatch.setattr(EasyMP3, "save", flaky)

    updated, errors = tagger.write_tags([str(bad), str(ok)], {"title": "T"})

    assert updated == 1
    assert errors == ["bad.mp3: disk full"]


def test_clearing_a_field_that_is_absent_is_not_an_error(music):
    track = make_track(music)

    updated, errors = tagger.write_tags([str(track)], {"title": "T"}, clear=["release_mbid", "genre"])

    assert (updated, errors) == (1, [])


def test_clearing_an_unknown_field_is_not_an_error(music):
    track = make_track(music)

    updated, errors = tagger.write_tags([str(track)], {"title": "Keep"}, clear=["title"])

    assert (updated, errors) == (1, [])


def test_list_tracks_limit_counts_each_track(music):
    for n in "abc":
        make_track(music, f"{n}.mp3")

    assert len(tagger.list_tracks(limit=2)) == 2
    assert len(tagger.list_tracks(limit=3)) == 3


def test_read_tags_defaults_every_missing_field_to_empty(music):
    track = make_track(music)

    tags = tagger.read_tags_for_path(str(track))

    for field in ("title", "artist", "albumartist", "album", "genre", "year", "tracknumber", "release_mbid"):
        assert tags[field] == ""


def test_read_tags_returns_every_field_plus_duration_and_mtime(music):
    import os

    track = make_track(music)
    tagger.write_tags(
        [str(track)],
        {"albumartist": "AA", "album": "Alb", "genre": "Shoegaze", "release_mbid": "mbid-1"},
    )
    os.utime(track, (1_700_000_000, 1_700_000_000))

    tags = tagger.read_tags_for_path(str(track))

    assert (tags["albumartist"], tags["album"], tags["genre"], tags["release_mbid"]) == ("AA", "Alb", "Shoegaze", "mbid-1")
    assert tags["added_date"] == 1_700_000_000
    assert tags["duration"] == 0
