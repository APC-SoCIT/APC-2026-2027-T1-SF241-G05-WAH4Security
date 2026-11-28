import sys
# Flags multi-line activity labels whose interior lines end with ';' (PlantUML ends the label there).
for p in sys.argv[1:]:
    lines=open(p).read().split('\n'); inlab=False
    for i,l in enumerate(lines,1):
        t=l.strip()
        if not inlab and (t.startswith(':') or t.startswith('backward:')):
            if t.endswith(';'): continue
            inlab=True; start=i; continue
        if inlab:
            if t.endswith(';'):
                nxt=lines[i].strip() if i < len(lines) else ''
                # label ends here; if next line looks like continuation text (not a keyword/lane/action), warn
                kw=('|',':','if','else','endif','repeat','end','stop','start','note','backward','fork','detach','kill','while','endwhile','switch','case','endswitch',"'",'')
                if not any(nxt.startswith(k) for k in kw):
                    print(f"{p}:{i}: label may end early -> next line '{nxt[:40]}'")
                inlab=False
