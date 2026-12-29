# Ascend 3D exercise animations

These keyframes cover 58 Ascend exercises. They use the MIT-licensed TalktoFit
v2.2.4 solver, rigs and equipment primitives. The original clips have one form
and are included in Zoe's platform-owner test panel.

With [TalktoFit v2.2.4](https://github.com/cihataykas/talktofit-3d-exercises) checked out at
`61230a8`, install `numpy` and `numba` in a Python 3.12 virtual environment.
From the Ascend repo root, run:

```sh
python -X utf8 frontend/scripts/zoe-3d/generate.py --talktofit /path/to/talktofit --out /path/to/rendered-clips --install
```

Use `--only <exercise-id>` with an existing output directory to rerender an
exercise. Keep published asset URLs immutable by giving revisions a new version
prefix and updating their mapping before installing them for release.
