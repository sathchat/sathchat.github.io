"""Builds articles/headphones/data.json: topics, scores, specs and the shape map. Run: python tools/headphones/build.py"""
import json
from pathlib import Path
import numpy as np
from topics import load, fit, tops, coherence, stability
from specs import *
here = Path(__file__).parent; notes = load(here / 'notes.txt'); ids = list(SPECS)
assert sorted({n['model'] for n in notes}) == sorted(ids)
K = 8
f, X, W, H = fit(notes, K)
# Named by hand after reading the top words; matched on an anchor word so a refit cannot silently swap labels.
ANCHOR = {'cushion': 'Comfort and cushions', 'build': 'Build', 'look': 'Look', 'sound': 'Sound', 'battery': 'Battery', 'control': 'Controls', 'app': 'App and EQ', 'anc': 'Noise cancelling and calls'}
name = [ANCHOR[f[t[0]]] for t in tops(H)]; assert len(set(name)) == K
order = [name.index(x) for x in ANCHOR.values()]
W = W[:, order]; H = H[order]; name = [name[i] for i in order]
P = W / np.maximum(W.sum(1, keepdims=True), 1e-9); P[P < .2] = 0     # a note counts toward a topic only if it is at least a fifth about it
s = np.array([n['s'] for n in notes]); M = np.array([ids.index(n['model']) for n in notes])
mean = (P * s[:, None]).sum(0) / P.sum(0); PRIOR = 1.5
score = np.zeros((len(ids), K)); cnt = np.zeros((len(ids), K), int)
for i in range(len(ids)):
    w = P[M == i]; score[i] = ((w * s[M == i][:, None]).sum(0) + PRIOR * mean) / (w.sum(0) + PRIOR); cnt[i] = (w > 0).sum(0)
B = name.index('Build'); C = name.index('Comfort and cushions')
# Shape and cushion distances (Gower: every feature scaled 0-1, categories are same or different)
S = {i: dict(zip(SCOLS, SHAPE[i])) for i in ids}
SH = [('fit', 2, 0), ('round', 1.5, 1), ('arm', 1, 0), ('band', 1, 0), ('bulk', 1, 4), ('metal', 1, 4)]
CU = [('plush', 1.5, 4), ('depth', 1.5, 4), ('airy', 1, 4), ('clamp', 1.5, 4), ('bandpad', 1, 4)]
def d(a, b, F):
    t = 0
    for k, w, r in F: t += w * ((S[a][k] != S[b][k]) if r == 0 else abs(S[a][k] - S[b][k]) / r)
    return t / sum(w for _, w, _ in F)
D = np.array([[(d(a, b, SH) + d(a, b, CU)) / 2 for b in ids] for a in ids])
J = np.eye(len(ids)) - 1 / len(ids); ev, V = np.linalg.eigh(-.5 * J @ (D ** 2) @ J); ix = np.argsort(-ev)[:2]
xy = V[:, ix] * np.sqrt(ev[ix]); iu = np.triu_indices(len(ids), 1)
fitr = np.corrcoef(D[iu], np.linalg.norm(xy[:, None] - xy[None], axis=2)[iu])[0, 1]
models = []
for i, m in enumerate(ids):
    sp = dict(zip(COLS, SPECS[m])); pads, bat, hinge = REPAIR[m]
    tough = {'build': round(2 * (score[i, B] + 1), 2), 'hinge': hinge, 'battery': 2 * bat, 'pads': pads, 'metal': round((S[m]['metal'] - 1) / 4, 2)}
    srcs = {}
    for n in notes:
        if n['model'] == m: srcs[n['outlet']] = n['url']
    models.append({'id': m, **sp, 'hours': sp['tested'] or sp['rated'], 'shape': {**S[m], 'est': S[m]['est'].split()}, 'score': [round(float(x), 2) for x in score[i]],
                   'n': cnt[i].tolist(), 'tough': tough, 'toughness': round(sum(tough.values()), 1), 'xy': [round(float(v), 3) for v in xy[i]], 'src': srcs,
                   'notes': [[n['s'], int(P[j].argmax()) if P[j].any() else -1, n['text'], n['outlet']] for j, n in enumerate(notes) if n['model'] == m]})
ks = []
for k in range(5, 14):
    _, x, _, h = fit(notes, k); ks.append([k, round(coherence(x, h), 3), round(stability(notes, k), 2)])
out = {'built': '2027-01-01', 'notes': len(notes), 'reviews': len({n['url'] for n in notes}), 'outlets': len({n['outlet'] for n in notes}),
       'topics': [{'name': name[t], 'words': [f[j] for j in tops(H)[t]], 'n': int((P.argmax(1) == t)[P.any(1)].sum()), 'mean': round(float(mean[t]), 2)} for t in range(K)],
       'ks': ks, 'mapfit': round(float(fitr), 2), 'features': {'shape': SH, 'cushion': CU}, 'models': models}
dest = here.parents[1] / 'articles/headphones/data.json'; dest.parent.mkdir(parents=True, exist_ok=True)
dest.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')))
if __name__ == '__main__':
    print(out['notes'], out['reviews'], out['outlets'], 'map r', out['mapfit'], 'K', ks)
    for t in out['topics']: print(t)
    for m in sorted(models, key=lambda m: -m['toughness']): print(f"{m['short']:14}", m['toughness'], m['tough'], m['score'], m['hours'], m['low'])
    for a in ['major4', 'apm2']: print(a, [(ids[j], round(1 - D[ids.index(a), j], 2)) for j in np.argsort(D[ids.index(a)])[1:8]])
    print('unassigned', int((~P.any(1)).sum()))
