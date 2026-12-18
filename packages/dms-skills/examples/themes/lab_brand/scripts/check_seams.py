"""Seam check for writing_style.md rule 13.

Lists places where a content word at the end of one sentence repeats in the first
words of the next ("...through shared meaning. Shared meaning is..."). Checks
paragraphs and table cells of a .docx. Usage: python check_seams.py draft.docx
Requires python-docx. Function words (about, would, the, ...) are ignored.
"""
import sys, re, docx
STOP = {"the","a","an","would","could","about","also","of","and","or","to","in","on","for","by","with","is","are","it","that","this","these","those","its","their","as","at","be","from","one","each"}
def words(s): return [w.lower() for w in re.findall(r"[A-Za-z][A-Za-z'-]*", s)]
def content(ws): return [w for w in ws if w not in STOP]
d = docx.Document(sys.argv[1])
texts = [p.text for p in d.paragraphs]
for t in d.tables:
    for r in t.rows:
        for c in r.cells: texts.append(c.text)
n = 0
for t in texts:
    sents = re.split(r'(?<=[.?!])\s+(?=[A-Z"])', t.strip())
    for a, b in zip(sents, sents[1:]):
        tail = content(words(a))[-3:]
        head = content(words(b))[:3]
        hit = set(tail) & set(head)
        hit = {w for w in hit if len(w) > 3}
        if hit:
            n += 1
            print(f"[{','.join(sorted(hit))}]\n  ...{a[-90:]}\n  {b[:90]}...\n")
print(n, "hits")
