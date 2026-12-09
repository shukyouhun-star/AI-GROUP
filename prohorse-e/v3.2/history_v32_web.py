"""Read-only v3.2 training status. Does not modify predictions or history."""
import json, hashlib
from pathlib import Path
from html import escape
from flask import jsonify, Response

def register(app, root):
    def read_report():
        p=Path(root)/"data"/"history_v32"/"report.json"
        r=json.loads(p.read_text(encoding="utf-8"))
        if r.get("version")!="3.2-research" or r.get("approval")!="BLOCKED":
            raise ValueError("Unexpected research report")
        if hashlib.sha256(p.with_name("model.json").read_bytes()).hexdigest()!=r.get("model_sha256"):
            raise ValueError("Research model hash mismatch")
        return r
    @app.get("/api/ml/v32/status")
    def history_v32_status():
        try:
            return jsonify(ok=True,report=read_report())
        except (OSError,ValueError,KeyError,TypeError) as e:
            return jsonify(ok=False,approval="BLOCKED",error=str(e)),503
    @app.get("/ml-v32")
    def history_v32_page():
        try:
            r=read_report(); scores=r["scores"]["test"]
            n=r["splits"]["test"]["races"]
            rows=[]
            for key,label in [("prior_finish","과거착순 기준"),("history","과거이력 ML"),("market","단승 인기순"),("market_research","단승 포함 연구 ML")]:
                m=scores[key]
                rows.append("<tr><td>"+label+"</td><td>"+str(m["winner"])+"/"+str(n)+"</td><td>"+str(m["top5_all"])+"/"+str(n)+"</td></tr>")
            body="<p>원천 "+str(r["audit"]["raw_races"])+"경주 · 유효 "+str(r["audit"]["eligible_races"])+"경주 · 최종 시험 "+str(n)+"경주</p><table><tr><th>모델</th><th>1착</th><th>5두 완전포함</th></tr>"+"".join(rows)+"</table>"
            body+="<p>순서 6개 적중(사후 연구): "+str(scores["market_research_order"]["exact_order_at6"])+"/"+str(n)+"</p><p>운영 적용 BLOCKED — 배당 시각 불명, 연승·확정 삼쌍승 자료 없음, 기기 회귀시험 미완료. 기존 예측은 변경하지 않습니다.</p>"
        except (OSError,ValueError,KeyError,TypeError) as e:
            body="<p>연구 결과를 열 수 없습니다: "+escape(str(e))+"</p>"
        return Response('<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PROHorse E v3.2 연구 검증</title><style>body{font:16px system-ui;max-width:900px;margin:24px auto;padding:12px}td,th{padding:10px;border:1px solid #999}table{border-collapse:collapse;width:100%}</style><a href="/">메인으로</a> · <a href="/kra">KRA 뷰어</a><h1>v3.2 실제 학습 검증</h1>'+body+'</html>',mimetype="text/html")
