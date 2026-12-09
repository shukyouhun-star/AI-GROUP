"""Apply v3.2 additively to an existing RaceOn infoapp. Back up before writes."""
import argparse, ast, shutil, tempfile, datetime
from pathlib import Path
from repair_kra_navigation import repair_html
SRC=Path(__file__).resolve().parent
JS_OLD='(function () {\n  const b = $("#kraPopup");\n  if (b) b.onclick = () => { location.href = "/kra"; };\n})();'
OLD_RESEARCH='from research_web import register as register_research_ml\nregister_research_ml(app)'
OPTIONAL_RESEARCH="""try:
    from research_web import register as register_research_ml
except ImportError as exc:
    _research_import_error = str(exc)
    print("[Happ] ML research unavailable:", _research_import_error)
    @app.get("/api/ml/status")
    def ml_unavailable():
        return jsonify(ok=False, approval="BLOCKED", error=_research_import_error), 503
else:
    register_research_ml(app)"""
REGISTER='from history_v32_web import register as register_history_v32\nregister_history_v32(app, os.path.dirname(os.path.abspath(__file__)))\n\n'
RETRY='def kra_popup():\n    if not krv_server_alive():\n        start_krv_server()\n    url ='
FILES=['repair_kra_navigation.py','history_v32.py','history_v32_web.py','update_v32.py','V32_README.md','data/history_v32/model.json','data/history_v32/report.json','data/history_v32/verification.json']

def prepare(dest):
    if dest==SRC: raise ValueError("source and destination identical")
    if not (dest/"app.py").is_file(): raise ValueError("existing app.py missing")
    hp=dest/"Happ.py"; ip=dest/"static/index.html"; jp=dest/"static/app.js"
    h=hp.read_text(encoding="utf-8"); i=repair_html(ip.read_text(encoding="utf-8")); j=jp.read_text(encoding="utf-8")
    if 'href="/ml-v32"' not in i:
        marker='</a>\n</header>'
        if i.count(marker)!=1: raise ValueError("header anchor mismatch")
        i=i.replace(marker,'</a>\n  <a class="btn ghost" href="/ml-v32">ML v3.2 연구</a>\n</header>',1)
    if 'def kra_popup():\n    url =' in h: h=h.replace('def kra_popup():\n    url =',RETRY,1)
    elif RETRY not in h: raise ValueError("KRA route anchor mismatch")
    h=h.replace(OLD_RESEARCH,OPTIONAL_RESEARCH,1)
    if 'register_history_v32(app,' not in h:
        anchor='if __name__ == "__main__":'
        if h.count(anchor)!=1: raise ValueError("Happ main anchor mismatch")
        h=h.replace(anchor,REGISTER+anchor,1)
    j=j.replace(JS_OLD,'// KRA navigation is a native same-tab link; no JavaScript listener required.',1)
    ast.parse(h)
    for rel in FILES:
        f=SRC/rel
        if not f.is_file():raise ValueError("missing package file: "+rel)
        if f.suffix==".py":ast.parse(f.read_text(encoding="utf-8"))
    return {hp:h.encode(),ip:i.encode(),jp:j.encode()}

def update(dest,check=False):
    dest=Path(dest).resolve(); changes=prepare(dest)
    if check: print("Preflight PASS");return
    backup=dest.with_name(dest.name+".backup.v32."+datetime.datetime.now().strftime("%Y%m%d-%H%M%S-%f"))
    shutil.copytree(dest,backup)
    print("Backup:",backup)
    for rel in FILES: changes[dest/rel]=(SRC/rel).read_bytes()
    try:
        for path,data in changes.items():
            path.parent.mkdir(parents=True,exist_ok=True)
            with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as f:
                f.write(data); tmp=Path(f.name)
            tmp.replace(path)
    except Exception:
        print("Update incomplete; stop app and restore full backup:",backup);raise
    print("v3.2 research update installed; prior predictions unchanged.")
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("dest");p.add_argument("--check",action="store_true")
    a=p.parse_args();update(a.dest,a.check)
