# WELFake dataset integrity audit

## Result

**Training was stopped. No genuine model was trained and no test metrics are available.**

The supplied file at inspection was `WELFake_Dataset.csv`.

- Observed file size: 206,258,176 bytes
- SHA-256: `9ce8efc3fca297f3096c4b22444f3a7ed29e0ee576d9f08bedb86a93b39c7b80`

A strict pandas CSV parse failed with:

```text
pandas.errors.ParserError:
Error tokenizing data. C error: EOF inside string starting at row 60727
```

A permissive Python-engine parse with malformed-line skipping was also attempted only to diagnose the issue. It warned about oversized fields, inconsistent field counts (for example, expected 4 fields but saw 6, 7, 10, 14, and more), and `unexpected end of data` around line 60775. It returned only 60,746 rows, not the expected 72,134. That partial parse is **not** suitable for model training or evaluation.

The training script now uses strict parsing and stops on parser errors. It does not use `on_bad_lines="skip"`, create synthetic replacements, or claim metrics from incomplete rows.

## Label mapping concern

The dataset's public documentation describes `0 = Fake` and `1 = Real`. During inspection, representative records appeared inconsistent with that description, and the observed label distribution also warrants a source-file-specific check. The training script therefore requires an explicit `--label-map` argument. Verify the mapping against the exact clean CSV release and representative known-source examples before training.

## Required next step

Obtain a clean, complete copy of the dataset from the dataset publisher, verify its schema and label semantics, and place it at `ml/data/WELFake_Dataset.csv`. Then follow the training instructions in `README.md`.

Do not use a parser option that skips malformed records merely to make training complete. If the publisher's valid CSV still fails, investigate and correct the source file in a documented, reproducible way before model training.
