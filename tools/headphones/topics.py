"""Topic model of the paraphrased review notes (TF-IDF + NMF). Needs numpy and scikit-learn.
Imported by build.py; run directly to compare topic counts."""
import re, sys
from pathlib import Path
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer, ENGLISH_STOP_WORDS
from sklearn.decomposition import NMF

# Different words for the same thing, folded together so the model sees one term.
SAME = [
    (r'noise[- ]cancel\w*', 'anc'), (r'ear ?(pads?|cushions?)|earpads?|\bpads?\b|cushion\w*|padd\w+|memory foam', 'cushion'),
    (r'ear ?cups?|\bcups?\b', 'earcup'), (r'comfort\w*|comfy', 'comfort'), (r'clamp\w*', 'clamp'),
    (r'\bcalls?\b|\bmics?\b|microphones?|\bvoice\b', 'calls'), (r'headbands?', 'headband'),
    (r'buttons?|knobs?|dial|roller|paddle|touch|physical|slider|crown', 'control'), (r'controls\b', 'control'),
    (r'battery life|battery|batteries|hours? (?:with|of)|playtime|charg\w+|endurance', 'battery'),
    (r'\bapp\b|equali[sz]er|\beq\b|customi[sz]\w*|presets?', 'app'), (r'styling|stylish|\blooks?\b|designs?|retro|finish', 'look'),
    (r'\bbuilds?\b|built|sturd\w+|durab\w+|rugged|plasticky|plastics?|hinges?|solid', 'build'),
    (r'sounds?|treble|mids|midrange|vocals|music', 'sound'), (r'\bheat\w*|overheat\w*|warm|hot|sweaty', 'heat'),
]
STOP = list(ENGLISH_STOP_WORDS | set('reviewer better best good great feel feels like long longer lasts lasted need model thanks far quite does just rated rating stays stay hours hour'.split()))

def load(path):
    notes, head = [], None
    for line in Path(path).read_text().splitlines():
        if not line or line[0] == '#': continue
        if line[0] == '@': head = [x.strip() for x in line[1:].split(' | ')]; continue
        notes.append(dict(model=head[0], outlet=head[1], url=head[2], s={'+': 1, '-': -1, '0': 0}[line[0]], text=line[2:]))
    return notes

def norm(t):
    t = t.lower()
    for a, b in SAME: t = re.sub(a, b, t)
    return t

def fit(notes, k, seed=0, idx=None):
    docs = [norm(n['text']) for n in notes]
    v = TfidfVectorizer(stop_words=STOP, min_df=4, sublinear_tf=True, token_pattern=r'[a-z]{3,}')
    X = v.fit_transform(docs)
    m = NMF(k, init='nndsvda' if idx is None else 'nndsvdar', random_state=seed, max_iter=800)
    W = m.fit_transform(X if idx is None else X[idx])
    return v.get_feature_names_out(), X, W, m.components_

def tops(H, n=8): return [list(np.argsort(-h)[:n]) for h in H]

def coherence(X, H, n=6):
    B = (X > 0).astype(float).toarray(); N = len(B); out = []
    for t in tops(H, n):
        for i in range(n):
            for j in range(i):
                pij = (B[:, t[i]] * B[:, t[j]]).sum() / N; pi, pj = B[:, t[i]].mean(), B[:, t[j]].mean()
                out.append(-1 if pij == 0 else np.log(pij / pi / pj) / -np.log(pij))
    return float(np.mean(out))

def stability(notes, k, runs=8):
    """Refit on random 80% samples; how much do the top words of matching topics overlap?"""
    from scipy.optimize import linear_sum_assignment
    _, _, _, H = fit(notes, k); base = [set(t) for t in tops(H)]; r = np.random.default_rng(0); s = []
    for _ in range(runs):
        _, _, _, h = fit(notes, k, idx=np.sort(r.choice(len(notes), int(.8 * len(notes)), replace=False)))
        J = np.array([[len(a & set(b)) / len(a | set(b)) for b in tops(h)] for a in base])
        s.append(J[linear_sum_assignment(-J)].mean())
    return float(np.mean(s))

if __name__ == '__main__':
    notes = load(Path(__file__).with_name('notes.txt'))
    for k in range(5, 14):
        f, X, W, H = fit(notes, k)
        print(k, 'coherence %.3f' % coherence(X, H), 'stability %.2f' % stability(notes, k))
    for k in [int(a) for a in sys.argv[1:]]:
        f, X, W, H = fit(notes, k); lab = W.argmax(1)
        for i, t in enumerate(tops(H)): print(k, i, (lab == i).sum(), ' '.join(f[j] for j in t))
