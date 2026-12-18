import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from train import normalize_text, parse_label_map


def test_parse_explicit_label_mapping():
    assert parse_label_map("0=FAKE,1=REAL") == {0: "FAKE", 1: "REAL"}
    assert parse_label_map("0=REAL,1=FAKE") == {0: "REAL", 1: "FAKE"}


def test_parse_label_mapping_rejects_ambiguous_values():
    try:
        parse_label_map("0=FAKE,1=FAKE")
    except ValueError:
        pass
    else:
        raise AssertionError("Ambiguous label map should be rejected.")


def test_normalize_text_removes_links_and_collapses_whitespace():
    result = normalize_text("Headline  https://example.test  <b>Body</b>\nmore")
    assert "https://" not in result
    assert "  " not in result
    assert "Headline" in result
    assert "Body" in result
