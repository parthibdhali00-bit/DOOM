import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient
from main import app


def test_health_reports_service_and_model_state():
    with TestClient(app) as client:
        response = client.get("/health")
        assert response.status_code == 200
        body = response.json()
        assert body["service"] == "doom-ml"
        assert "modelTrained" in body
        assert body["modelStatus"] in {"ready", "not_trained"}


def test_model_info_endpoint_exists():
    with TestClient(app) as client:
        response = client.get("/model-info")
        assert response.status_code == 200
        assert "serviceStatus" in response.json()


def test_prediction_validates_short_text():
    with TestClient(app) as client:
        response = client.post("/predict", json={"text": "too short"})
        assert response.status_code == 422


def test_prediction_is_never_silently_fabricated():
    with TestClient(app) as client:
        health = client.get("/health").json()
        response = client.post(
            "/predict",
            json={"text": "This is a sufficiently long sample statement used for a smoke test."},
        )
        if health["modelTrained"]:
            assert response.status_code == 200
            assert response.json()["prediction"] in {"FAKE", "REAL"}
        else:
            assert response.status_code == 503
