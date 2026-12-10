import re,sys
log=open(sys.argv[1]).read()
blocks=re.split(r'\n(?=\S.*LOG:  duration:)',log)
for b in blocks:
  m=re.search(r'duration: ([\d.]+) ms',b)
  if not m: continue
  q=re.search(r'Query Text: (.*?)\n\t(?:Query Parameters|[A-Z][a-zA-Z ]+  \(cost)',b,re.S)
  qt=' '.join((q.group(1) if q else '?').split())[:110]
  seqs=[]
  for sm in re.finditer(r'Seq Scan on (\w+).*?actual time=[\d.]+\.\.[\d.]+ rows=(\d+) loops=(\d+)\)(?:\n\s+Filter:[^\n]*)?(?:\n\s+Rows Removed by Filter: (\d+))?',b):
    seqs.append(f"{sm.group(1)}(rows={sm.group(2)},loops={sm.group(3)},removed={sm.group(4)})")
  hit=re.search(r'Buffers: shared hit=(\d+)',b)
  print(f"{float(m.group(1)):8.3f} ms  hit={hit.group(1) if hit else '-':>6}  {qt}")
  if seqs: print('            seq:',', '.join(seqs))
