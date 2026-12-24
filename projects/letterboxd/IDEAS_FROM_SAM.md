# Ideas stemmed from Sam Learner's letterboxd_recommendations

Sam Learner's [letterboxd_recommendations](https://github.com/sdl60660/letterboxd_recommendations) (GPL-3.0) is the
baseline this project builds on. **No code is copied.** Each idea below is reimplemented from scratch, credited here and
on the About page, and benchmarked against an alternative. Fill in the last column as experiments land.

| Idea | Sam's approach | Our alternative | Benchmark result |
| --- | --- | --- | --- |
| Rating model | SVD (Surprise) on scraped ratings | SVD++ / ALS (implicit) / LightFM with Wikidata side features | — |
| New users without retraining | Fold-in: project a new user's ratings onto learned item factors | Fold-in vs. few-step ALS refit vs. item-kNN cold path; compare RMSE and latency | — |
| Candidate size | Score all films, sort | ~500 candidates from CF + content similarity, then re-rank | — |
| Popularity control | Slider that filters by number of ratings | Popularity slider kept; add diversity/equity slider (0 = Sam's behavior) | — |
| Speed vs. quality | Slider choosing how much of the profile to pull | Speed slider kept for uploads (sample size), moot once uploads replace profile pulls | — |
| Data collection | Scrape public profiles; opt-in checkbox to add your ratings to the DB | Upload your own export (consent by design); three separate opt-ins; delete-my-data form | n/a (policy, not accuracy) |
| Caching user history | Mongo cache of scraped profiles | Postgres tables of consented ratings only; room state TTL 24 h | — |
| Username lookup | Exact match or fail | Fuzzy "Did you mean" over a consented index (RapidFuzz / SymSpell) | top-1 / top-3 hit rate, latency < 50 ms |

Sources checked on 2026-12-05: Letterboxd Terms of Use §6 (no automated access), Letterboxd API page (no access for
recommendation or personal projects at this time), TMDB API Terms §1.C (no use in ML applications), so film metadata
comes from Wikidata (CC0).
