import pytest

from services.download_worker import _sanitize


@pytest.mark.parametrize("name", ["..", ".", "...", " .. ", "../..", "..\\.."])
def test_dot_segments_never_survive_as_a_path_component(name):
    assert _sanitize(name) not in {"..", "."}
    assert "/" not in _sanitize(name) and "\\" not in _sanitize(name)


def test_path_separators_are_removed():
    assert _sanitize("AC/DC") == "ACDC"
    assert _sanitize("a\\b") == "ab"


@pytest.mark.parametrize("char", list('<>:"|?*'))
def test_filesystem_reserved_characters_are_removed(char):
    assert _sanitize(f"a{char}b") == "ab"


def test_surrounding_whitespace_and_trailing_dots_are_trimmed():
    assert _sanitize("  Song Name...  ") == "Song Name"


def test_names_are_capped_at_200_characters():
    assert len(_sanitize("x" * 500)) == 200


def test_ordinary_names_pass_through_unchanged():
    assert _sanitize("Mötley Crüe - Home Sweet Home") == "Mötley Crüe - Home Sweet Home"


def test_only_trailing_dots_are_trimmed_not_other_characters():
    assert _sanitize("Malcolm X") == "Malcolm X"
    assert _sanitize("Song.v2") == "Song.v2"
