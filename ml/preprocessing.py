"""Shared text normalization used during training and inference."""
from __future__ import annotations

import re
from html import unescape
from typing import Any

from sklearn.base import BaseEstimator, TransformerMixin


def normalize_text(value: Any) -> str:
    text = unescape(str(value or ""))
    text = re.sub(r"https?://\S+|www\.\S+", " ", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", text).strip()


class TextNormalizer(BaseEstimator, TransformerMixin):
    """Pickle-safe sklearn transformer for shared train/inference normalization."""

    def fit(self, X, y=None):
        return self

    def transform(self, X):
        return [normalize_text(value) for value in X]
