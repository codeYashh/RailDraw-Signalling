import os
import re
import sqlite3
import tempfile
import pytest

from backend import database, dxf_exporter, models, ai_service


def test_models_have_no_hardcoded_l1_l12_sample_defaults():
    proj = models.DrawingProject()
    assert proj.name == ""
    assert proj.startNode.id == ""
    assert proj.endNode.id == ""
    assert "L12" not in proj.metadata.workName


def test_database_does_not_auto_seed_sample_projects(monkeypatch):
    with tempfile.TemporaryDirectory() as tmpdir:
        db_path = os.path.join(tmpdir, "test_raildraw.db")
        monkeypatch.setattr(database, "DB_PATH", db_path)
        database.init_db()
        conn = sqlite3.connect(db_path)
        cur = conn.cursor()
        cur.execute("SELECT COUNT(*) FROM projects")
        count = cur.fetchone()[0]
        conn.close()
        assert count == 0, "Production DB must not auto-seed sample diagrams."


def test_dxf_exporter_rejects_empty_project_instead_of_defaulting():
    with pytest.raises(ValueError):
        dxf_exporter.create_dxf_drawing({"segments": [], "startNode": {}, "endNode": {}})

    with pytest.raises(ValueError):
        dxf_exporter.create_dxf_drawing(
            {
                "segments": [{"length": 100, "layingMethod": "Normal Trenching"}],
                "startNode": {"id": ""},
                "endNode": {"id": ""},
            }
        )


def test_no_hardcoded_gemini_api_key_in_source():
    root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    key_pattern = re.compile(r"AIza[0-9A-Za-z\-_]{20,}")
    for folder in ["backend", os.path.join("frontend", "src")]:
        target = os.path.join(root, folder)
        for dirpath, _dirnames, filenames in os.walk(target):
            for fname in filenames:
                if not fname.endswith((".py", ".ts", ".tsx", ".js", ".jsx")):
                    continue
                fpath = os.path.join(dirpath, fname)
                with open(fpath, "r", encoding="utf-8", errors="ignore") as f:
                    content = f.read()
                assert not key_pattern.search(content), f"Hardcoded API key found in {fpath}"
    assert ai_service.get_gemini_api_key() == os.environ.get("GEMINI_API_KEY", "").strip()
