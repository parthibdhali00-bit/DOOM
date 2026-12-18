"""
Train and evaluate the DOOM WELFake text-classification pipeline.

IMPORTANT DATA VALIDATION
The source dataset documentation and the supplied CSV's sample content raised
a label-semantics concern during inspection. The operator must provide an
explicit --label-map after checking the exact source release. Training stops
on malformed CSV data. Do not treat predictions as factual verification.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
)
from sklearn.model_selection import train_test_split
from sklearn.naive_bayes import MultinomialNB
from sklearn.pipeline import Pipeline
from preprocessing import TextNormalizer, normalize_text
from sklearn.svm import LinearSVC

ROOT = Path(__file__).resolve().parent
ARTIFACTS = ROOT / "artifacts"
RANDOM_STATE = 42
CLASS_ORDER = ["FAKE", "REAL"]




def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def parse_label_map(value: str) -> dict[int, str]:
    mapping: dict[int, str] = {}
    for part in value.split(","):
        if "=" not in part:
            raise ValueError("Label map must look like 0=REAL,1=FAKE.")
        raw, target = part.split("=", 1)
        mapping[int(raw.strip())] = target.strip().upper()
    if set(mapping) != {0, 1} or set(mapping.values()) != {"FAKE", "REAL"}:
        raise ValueError("Label map must map 0 and 1 exactly once to FAKE and REAL.")
    return mapping


def metric_pack(y_true, y_pred) -> dict[str, float]:
    return {
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 6),
        "precision_macro": round(float(precision_score(y_true, y_pred, average="macro", zero_division=0)), 6),
        "recall_macro": round(float(recall_score(y_true, y_pred, average="macro", zero_division=0)), 6),
        "f1_macro": round(float(f1_score(y_true, y_pred, average="macro", zero_division=0)), 6),
        "f1_weighted": round(float(f1_score(y_true, y_pred, average="weighted", zero_division=0)), 6),
    }


def json_write(path: Path, payload: Any) -> None:
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")


def load_and_clean(csv_path: Path, title_column: str, text_column: str, label_column: str,
                   label_map: dict[int, str]):
    try:
        raw = pd.read_csv(csv_path, low_memory=False, on_bad_lines="error")
    except pd.errors.ParserError as exc:
        raise SystemExit(
            "DATASET INTEGRITY ERROR: the CSV parser found malformed quoting or inconsistent fields. "
            "Training stopped; no rows were skipped or repaired automatically. "
            f"Parser detail: {exc}"
        ) from exc
    original_columns = list(raw.columns)
    normalized_columns = {str(c).strip().lower(): c for c in raw.columns}
    resolved = {}
    for requested in (title_column, text_column, label_column):
        key = requested.strip().lower()
        if key not in normalized_columns:
            raise SystemExit(
                f"Required column '{requested}' not found. Available columns: {original_columns}"
            )
        resolved[requested] = normalized_columns[key]

    title_col = resolved[title_column]
    body_col = resolved[text_column]
    label_col = resolved[label_column]
    rows_before = len(raw)

    # Preserve counts for the audit report before removing invalid records.
    missing_title = int(raw[title_col].isna().sum())
    missing_body = int(raw[body_col].isna().sum())
    missing_label = int(raw[label_col].isna().sum())

    work = raw[[title_col, body_col, label_col]].copy()
    work[label_col] = pd.to_numeric(work[label_col], errors="coerce")
    invalid_label_mask = work[label_col].isna() | ~work[label_col].isin([0, 1])
    invalid_labels = int(invalid_label_mask.sum())
    work = work.loc[~invalid_label_mask].copy()

    before_null_drop = len(work)
    work = work.dropna(subset=[title_col, body_col])
    dropped_null_text = before_null_drop - len(work)

    titles = work[title_col].map(normalize_text)
    bodies = work[body_col].map(normalize_text)
    work["combined_text"] = (titles + " " + bodies).str.replace(r"\s+", " ", regex=True).str.strip()

    too_short = work["combined_text"].str.len() < 20
    dropped_short = int(too_short.sum())
    work = work.loc[~too_short].copy()

    # Exact duplicate removal is done before splitting to prevent near-certain
    # train/test leakage. Conflicting-label duplicate groups are excluded.
    duplicate_groups = work.groupby("combined_text", sort=False)[label_col].nunique()
    conflicting_texts = set(duplicate_groups[duplicate_groups > 1].index)
    conflict_rows = int(work["combined_text"].isin(conflicting_texts).sum())
    if conflicting_texts:
        work = work.loc[~work["combined_text"].isin(conflicting_texts)].copy()
    rows_before_dedupe = len(work)
    work = work.drop_duplicates(subset=["combined_text"], keep="first").copy()
    duplicate_rows = rows_before_dedupe - len(work)

    raw_counts = {str(int(k)): int(v) for k, v in raw[label_col].value_counts(dropna=False).items()}
    numeric_counts = {str(int(k)): int(v) for k, v in work[label_col].value_counts().items()}
    work["target"] = work[label_col].astype(int).map(label_map)
    if work["target"].nunique() != 2 or len(work) < 100:
        raise SystemExit("After cleaning, the dataset must contain at least 100 rows and both classes.")

    stats = {
        "datasetName": csv_path.name,
        "datasetSha256": sha256_file(csv_path),
        "rowsBeforeCleaning": int(rows_before),
        "rowsAfterCleaning": int(len(work)),
        "missingTitleRows": missing_title,
        "missingBodyRows": missing_body,
        "missingLabelRows": missing_label,
        "invalidLabelRows": invalid_labels,
        "rowsDroppedForMissingTitleOrBody": int(dropped_null_text),
        "rowsDroppedForTextShorterThan20Characters": dropped_short,
        "conflictingDuplicateRowsDropped": conflict_rows,
        "exactDuplicateRowsDropped": int(duplicate_rows),
        "rawLabelCounts": raw_counts,
        "cleanedRawLabelCounts": numeric_counts,
        "cleanedTargetCounts": {k: int(v) for k, v in work["target"].value_counts().items()},
        "sourceColumns": original_columns,
        "resolvedColumns": {
            "title": str(title_col), "text": str(body_col), "label": str(label_col)
        },
        "textConstruction": "normalized_title + single_space + normalized_article_text",
        "labelMapping": {str(k): v for k, v in label_map.items()},
        "labelMappingAudit": {
            "note": "Raw label mapping was supplied explicitly by the operator. The supplied CSV showed apparent semantic inconsistencies in sample-content inspection; verify the mapping against the exact source-file release.",
            "mappingMustBeVerifiedAgainstExactDatasetRelease": True
        },
        "preprocessing": [
            "HTML entity decoding",
            "Remove URL strings and HTML tags",
            "Collapse whitespace",
            "TF-IDF lowercasing",
            "English stop-word filtering",
            "Unigrams and bigrams",
            "No stemming or lemmatization"
        ]
    }
    return work[["combined_text", "target"]].reset_index(drop=True), stats


def build_vectorizer(max_features: int) -> TfidfVectorizer:
    return TfidfVectorizer(
        lowercase=True,
        strip_accents="unicode",
        stop_words="english",
        ngram_range=(1, 2),
        min_df=2,
        max_df=0.98,
        max_features=max_features,
        sublinear_tf=True,
        dtype=np.float32,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Train DOOM's WELFake TF-IDF classifier.")
    parser.add_argument("--csv", default=str(ROOT / "data" / "WELFake_Dataset.csv"))
    parser.add_argument("--title-column", default="title")
    parser.add_argument("--text-column", default="text")
    parser.add_argument("--label-column", default="label")
    parser.add_argument("--label-map", required=True,
                        help="Required explicit raw-label mapping, e.g. 0=FAKE,1=REAL. Verify against the exact dataset release first.")
    parser.add_argument("--random-state", type=int, default=RANDOM_STATE)
    parser.add_argument("--max-features", type=int, default=200000)
    parser.add_argument("--max-iter", type=int, default=1500)
    args = parser.parse_args()

    csv_path = Path(args.csv).expanduser()
    if not csv_path.is_absolute():
        csv_path = (ROOT / csv_path).resolve()
    if not csv_path.is_file():
        raise SystemExit(f"Dataset not found: {csv_path}. Training stopped; no synthetic substitute was used.")

    label_map = parse_label_map(args.label_map)
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    print(f"Loading dataset: {csv_path}", flush=True)
    data, stats = load_and_clean(
        csv_path, args.title_column, args.text_column, args.label_column, label_map
    )
    print(f"Usable unique rows: {len(data):,}", flush=True)
    print(f"Cleaned class counts: {stats['cleanedTargetCounts']}", flush=True)

    X = data["combined_text"]
    y = data["target"]

    # 70/15/15 stratified split: the final test set is not touched during
    # preprocessing/model selection, other than label-stratified sampling.
    X_train, X_temp, y_train, y_temp = train_test_split(
        X, y, test_size=0.30, random_state=args.random_state, stratify=y
    )
    X_val, X_test, y_val, y_test = train_test_split(
        X_temp, y_temp, test_size=0.50, random_state=args.random_state, stratify=y_temp
    )

    print("Fitting TF-IDF on training data only...", flush=True)
    vectorizer = build_vectorizer(args.max_features)
    X_train_vec = vectorizer.fit_transform(X_train)
    X_val_vec = vectorizer.transform(X_val)
    print(f"TF-IDF: {X_train_vec.shape[0]:,} rows × {X_train_vec.shape[1]:,} features", flush=True)

    candidates = {
        "LogisticRegression": LogisticRegression(
            C=1.0, max_iter=args.max_iter, class_weight="balanced", solver="liblinear",
            random_state=args.random_state
        ),
        "LinearSVC": LinearSVC(C=1.0, max_iter=max(args.max_iter * 3, 3000), dual="auto",
                              random_state=args.random_state),
        "MultinomialNB": MultinomialNB(alpha=0.5),
    }

    validation_results: dict[str, dict[str, float]] = {}
    best_name = None
    best_model = None
    best_score = -1.0
    best_accuracy = -1.0

    for name, estimator in candidates.items():
        print(f"Training {name}...", flush=True)
        estimator.fit(X_train_vec, y_train)
        predictions = estimator.predict(X_val_vec)
        metrics = metric_pack(y_val, predictions)
        validation_results[name] = metrics
        print(f"  validation macro-F1={metrics['f1_macro']:.4f}; accuracy={metrics['accuracy']:.4f}", flush=True)
        if (metrics["f1_macro"] > best_score or
                (metrics["f1_macro"] == best_score and metrics["accuracy"] > best_accuracy)):
            best_score = metrics["f1_macro"]
            best_accuracy = metrics["accuracy"]
            best_name = name
            best_model = estimator

    assert best_name is not None and best_model is not None

    # Refit selected architecture using train + validation, then perform one
    # final evaluation on the untouched test partition.
    X_trainval = pd.concat([X_train, X_val], ignore_index=True)
    y_trainval = pd.concat([y_train, y_val], ignore_index=True)
    final_vectorizer = build_vectorizer(args.max_features)
    X_trainval_vec = final_vectorizer.fit_transform(X_trainval)
    X_test_vec = final_vectorizer.transform(X_test)
    final_estimator = candidates[best_name]
    final_estimator.fit(X_trainval_vec, y_trainval)
    test_predictions = final_estimator.predict(X_test_vec)
    test_metrics = metric_pack(y_test, test_predictions)
    report = classification_report(
        y_test, test_predictions, labels=CLASS_ORDER, output_dict=True, zero_division=0
    )
    matrix = confusion_matrix(y_test, test_predictions, labels=CLASS_ORDER).tolist()

    pipeline = Pipeline([
        ("normalize", TextNormalizer()),
        ("tfidf", final_vectorizer),
        ("classifier", final_estimator),
    ])
    joblib_path = ARTIFACTS / "fake_news_pipeline.joblib"
    joblib.dump(pipeline, joblib_path, compress=3)

    model_version = "doom-welfake-" + datetime.now(timezone.utc).strftime("%Y%m%d")
    comparison = {
        "selectionMetric": "validation macro F1 (accuracy tie-breaker)",
        "validationResults": validation_results,
        "selectedModel": best_name,
        "validationSetRows": int(len(X_val)),
        "testSetRows": int(len(X_test)),
        "testSetWasUsedForModelSelection": False,
    }
    evaluation = {
        "modelVersion": model_version,
        "selectedModel": best_name,
        "testMetrics": test_metrics,
        "classificationReport": report,
        "confusionMatrix": {
            "labels": CLASS_ORDER,
            "matrix": matrix,
            "interpretation": "Rows are actual labels; columns are predicted labels."
        },
        "testSetWasUsedForModelSelection": False,
    }
    config = {
        "randomState": args.random_state,
        "split": {"train": 0.70, "validation": 0.15, "test": 0.15, "stratified": True},
        "vectorizer": {
            "type": "TfidfVectorizer", "ngramRange": [1, 2], "maxFeatures": args.max_features,
            "minDf": 2, "maxDf": 0.98, "stopWords": "english",
            "sublinearTf": True, "stripAccents": "unicode"
        },
        "candidateModels": list(candidates.keys()),
        "selectionMetric": "validation macro F1; validation accuracy tie-breaker",
        "selectedModel": best_name,
        "scikitLearnVersion": sklearn.__version__,
        "pythonVersion": sys.version.split()[0],
        "labelMapping": {str(k): v for k, v in label_map.items()},
    }
    info = {
        "status": "trained",
        "mode": "WELFAKE_TRAINED",
        "modelVersion": model_version,
        "trainingRows": int(len(X_trainval)),
        "trainingRowsExcludingValidation": int(len(X_train)),
        "validationRows": int(len(X_val)),
        "testRows": int(len(X_test)),
        "sourceFile": csv_path.name,
        "datasetSha256": stats["datasetSha256"],
        "classes": CLASS_ORDER,
        "labelMapping": {str(k): v for k, v in label_map.items()},
        "selectedModel": best_name,
        "testMetrics": test_metrics,
        "modelFile": joblib_path.name,
        "trainedAt": datetime.now(timezone.utc).isoformat(),
        "warning": "This text classifier detects patterns in a historical labeled dataset. It does not verify claims or establish factual truth.",
        "labelAuditWarning": stats["labelMappingAudit"]["note"],
    }

    json_write(ARTIFACTS / "dataset_stats.json", stats)
    json_write(ARTIFACTS / "model_comparison.json", comparison)
    json_write(ARTIFACTS / "evaluation_report.json", evaluation)
    json_write(ARTIFACTS / "training_config.json", config)
    json_write(ARTIFACTS / "model_info.json", info)

    summary_lines = [
        "DOOM WELFake model evaluation",
        f"Dataset: {csv_path.name}",
        f"Dataset SHA-256: {stats['datasetSha256']}",
        f"Unique usable rows: {len(data):,}",
        f"Selected model: {best_name}",
        "",
        "Validation model comparison:",
    ]
    summary_lines += [
        f"- {name}: accuracy={m['accuracy']:.4f}, macro precision={m['precision_macro']:.4f}, "
        f"macro recall={m['recall_macro']:.4f}, macro F1={m['f1_macro']:.4f}"
        for name, m in validation_results.items()
    ]
    summary_lines += [
        "",
        "Untouched test set:",
        *(f"- {key}: {value:.4f}" for key, value in test_metrics.items()),
        "",
        "Confusion matrix (rows actual, columns predicted; labels FAKE, REAL):",
        json.dumps(matrix),
        "",
        "Label mapping warning:",
        stats["labelMappingAudit"]["note"],
    ]
    (ARTIFACTS / "evaluation_summary.txt").write_text("\n".join(summary_lines), encoding="utf-8")

    print("\nSelected model:", best_name, flush=True)
    print("Untouched test metrics:", json.dumps(test_metrics, indent=2), flush=True)
    print("Confusion matrix:", matrix, flush=True)
    print("Saved artifacts to:", ARTIFACTS, flush=True)
    print("Reminder: this model is a supplementary classification signal, not a fact-check.", flush=True)


if __name__ == "__main__":
    main()
