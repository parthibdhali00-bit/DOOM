# Training data

The training script expects a CSV with three columns:

- `title`: headline
- `text`: article body
- `label`: binary source label

It combines normalized title and body text. The raw label mapping must be supplied explicitly with `--label-map` because the supplied CSV's observed content and the public dataset documentation appeared inconsistent during inspection.

Example command after verifying the mapping and placing a valid CSV in this folder:

```powershell
python train.py --csv data/WELFake_Dataset.csv --label-map 0=FAKE,1=REAL
```

Do not assume the example mapping is correct for every copy of WELFake. Check the exact source release and representative rows first. The script does not guess or automatically reverse labels.


The CSV uploaded for this repair could not be parsed strictly: pandas reported `EOF inside string starting at row 60727`; a permissive parser reported malformed field counts and unexpected end of data. Training was stopped rather than skipping or inventing rows. See `TRAINING_DATA_AUDIT.md`.
