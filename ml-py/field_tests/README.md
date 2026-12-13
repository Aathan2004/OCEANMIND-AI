# Field tests — your own photos

Put real photos here (they are git-ignored; only this README is committed):

```
field_tests/
  supported/Thunnus_Albacares/*.jpg        # folder name = exact class name from models/classes.json
  supported/Lutjanus_Bohar/*.jpg
  supported/Epinephelus_Areolatus/*.jpg
  supported/Lethrinus_Miniatus/*.jpg
  supported/Carcharhinus_Falciformis/*.jpg
  unseen/clownfish/*.jpg                   # fish NOT in the model
  unseen/angelfish/*.jpg
  unseen/butterflyfish/*.jpg
  unseen/common_carp/*.jpg
  non_fish/*.jpg                           # people, food, cars, landscapes ...
```

Run (from `ml-py/`, with the venv active):

```bash
python training/evaluate_field_images.py field_tests --degrade
```

`--degrade` also tests a blurred and a darkened copy of every supported photo.
The report is written to `field_tests/field_test_report.md` (+ `.json`):
correct / incorrect / rejected per group, Top-1 and Top-5 on supported species,
and how often unseen species and non-fish images were correctly rejected.

Tips: use 5–10 clear photos per species from different sources; check the
species name of every photo (e.g. on FishBase) — a wrong label makes the model
look wrong.
