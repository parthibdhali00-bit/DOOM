"""FastAPI inference service for the DOOM supplementary text classifier."""
from __future__ import annotations

import json
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import joblib
from preprocessing import TextNormalizer  # required to unpickle the trained pipeline
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator

ROOT = Path(__file__).resolve().parent
MODEL_PATH = ROOT / "artifacts" / "fake_news_pipeline.joblib"
INFO_PATH = ROOT / "artifacts" / "model_info.json"

MODEL: Any = None
MODEL_INFO: dict[str, Any] = {}
MODEL_LOAD_ERROR: str | None = None


def read_model_info() -> dict[str, Any]:
    if not INFO_PATH.exists():
        return {"status": "not_trained", "mode": "MODEL_NOT_TRAINED"}
    try:
        value = json.loads(INFO_PATH.read_text(encoding="utf-8"))
        return value if isinstance(value, dict) else {"status": "not_trained", "mode": "MODEL_NOT_TRAINED"}
    except (OSError, json.JSONDecodeError):
        return {"status": "metadata_error", "mode": "MODEL_NOT_TRAINED"}


def load_trained_model() -> None:
    global MODEL, MODEL_INFO, MODEL_LOAD_ERROR
    MODEL = None
    MODEL_LOAD_ERROR = None
    MODEL_INFO = read_model_info()

    mode = str(MODEL_INFO.get("mode", "")).upper()
    trained_flag = MODEL_INFO.get("status") == "trained" and mode not in {
        "", "DEMO_ONLY", "MODEL_NOT_TRAINED", "UNKNOWN"
    }
    if not trained_flag:
        MODEL_LOAD_ERROR = "No genuine trained model is available. Run ml/train.py with a validated dataset."
        return
    if not MODEL_PATH.is_file():
        MODEL_LOAD_ERROR = f"Trained model file is missing: {MODEL_PATH.name}"
        return

    try:
        MODEL = joblib.load(MODEL_PATH)
    except Exception as exc:
        MODEL_LOAD_ERROR = f"Model loading failed: {type(exc).__name__}: {exc}"
        MODEL = None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    load_trained_model()
    yield


app = FastAPI(
    title="DOOM ML Classification Service",
    description="Supplementary WELFake-trained text classification. This service does not establish factual truth.",
    version="2.0.0",
    lifespan=lifespan,
)


class PredictionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(min_length=20, max_length=30000)

    @field_validator("text")
    @classmethod
    def validate_text(cls, value: str) -> str:
        cleaned = value.replace("\x00", "").strip()
        if len(cleaned) < 20:
            raise ValueError("Text must contain at least 20 non-whitespace characters.")
        return cleaned


@app.get("/health")
def health():
    return {
        "status": "ok" if MODEL is not None else "degraded",
        "service": "doom-ml",
        "modelTrained": MODEL is not None,
        "modelStatus": "ready" if MODEL is not None else "not_trained",
        "modelLoadError": MODEL_LOAD_ERROR,
        "modelMode": MODEL_INFO.get("mode", "MODEL_NOT_TRAINED"),
        "modelVersion": MODEL_INFO.get("modelVersion"),
        "trainingRows": MODEL_INFO.get("trainingRows"),
        "selectedModel": MODEL_INFO.get("selectedModel"),
    }


@app.get("/model-info")
def get_model_info():
    return {
        **MODEL_INFO,
        "serviceStatus": "ready" if MODEL is not None else "not_trained",
        "modelLoadError": MODEL_LOAD_ERROR,
        "modelFilePresent": MODEL_PATH.is_file(),
    }


@app.post("/predict")
def predict(payload: PredictionRequest):
    if MODEL is None:
        raise HTTPException(
            status_code=503,
            detail=MODEL_LOAD_ERROR or "A trained model is not available.",
        )
    try:
        prediction = str(MODEL.predict([payload.text])[0])
        probabilities = {}
        if hasattr(MODEL, "predict_proba"):
            probability_values = MODEL.predict_proba([payload.text])[0]
            probabilities = {
                str(label): round(float(probability), 6)
                for label, probability in zip(MODEL.classes_, probability_values)
            }
        return {
            "status": "ok",
            "prediction": prediction,
            "probabilities": probabilities,
            "modelMode": MODEL_INFO.get("mode", "unknown"),
            "modelVersion": MODEL_INFO.get("modelVersion"),
            "warning": (
                "This prediction is a supplementary pattern classification based on a historical dataset. "
                "It is not a fact-check and does not prove that the submitted claim is true or false."
            ),
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Model inference failed.") from exc
