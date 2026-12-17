# Sound pipeline (see README, "Sounds")

Needs Python 3.11, ffmpeg, and: torch, transformers, numpy, scipy, requests.
Downloaded audio goes to `audio/` here and is not committed.

    python scrape.py      # search Freesound (CC0 only) -> candidates.json
    python analyse.py     # CLAP scoring + best window  -> analysis.json
    # choose, by ear and by description              -> picks.json
    python render.py      # seamless loops               -> ../../sounds/
    python publish.py     # table into index.html, credits
    python final_check.py # re-score the shipped files
