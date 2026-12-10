from pathlib import Path
import re
root=Path(__file__).resolve().parent
files=['render.mjs','../supabase/functions/campaign-workspace/core.mjs','editor-model.mjs','editor-render.mjs','brand-model.mjs','font-registry.mjs','editor-ui.mjs']
chunks=[]
for f in files:
 s=(root/f).read_text();s=re.sub(r'^import .*?;\s*$', '', s, flags=re.M);s=s.replace('export ','')
 if f=='editor-ui.mjs':s=s.replace('buildDraft(', 'draft(')
 chunks.append(s)
html=(root/'editor.html').read_text().replace('<script type="module" src="./editor-ui.mjs"></script>','<script type="module">'+ '\n'.join(chunks)+'</script>')
(root/'editor_standalone.html').write_text(html)
