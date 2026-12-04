import re
from pathlib import Path

COMPOSE = (Path(__file__).resolve().parent.parent / "docker-compose.yml").read_text()


def test_every_music_mount_is_overridable_from_env():
    mounts = re.findall(r"^\s*-\s*(\S+):/music\b\S*\s*$", COMPOSE, re.MULTILINE)
    assert len(mounts) == 2
    assert set(mounts) == {"${MUSIC_PATH:-./data/music}"}
