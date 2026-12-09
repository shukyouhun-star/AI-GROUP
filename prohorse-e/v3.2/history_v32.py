"""PROHorse E v3.2 offline historical research. No API and no pickle loading.
Outputs numeric JSON research weights and an audit report; never production-approved.
"""
import argparse, hashlib, itertools, json
from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

REQUIRED = ["경마장","경주일자","경주번호","경주키","게이트번호","마ID","부담중량","마체중","단승배당","기수ID","조교사ID","순위"]
def digest(path):
    with open(path,"rb") as f:
        return hashlib.file_digest(f,"sha256").hexdigest()
def load(path,state):
    d=pd.read_csv(path,low_memory=False,dtype={"마ID":str,"기수ID":str,"조교사ID":str,"경주키":str})
    if not set(REQUIRED)<=set(d): raise ValueError("CSV schema incomplete")
    d["date"]=pd.to_datetime(d["경주일자"],format="%Y-%m-%d",errors="raise")
    if d.duplicated(["경주키","게이트번호"]).any(): raise ValueError("duplicate race/gate")
    for col in ["게이트번호","순위","경주번호","부담중량","마체중","단승배당"]:
        d[col]=pd.to_numeric(d[col],errors="raise")
    keys=set(d["경주키"])
    done=json.loads(Path(state).read_text(encoding="utf-8"))["completed_races"]
    if len(done)!=len(set(done)) or set(done)!=keys: raise ValueError("crawl keys disagree")
    code=d["경마장"].map({"서울":"1","영남(부경/영천)":"3","제주":"2"})
    expected=code+":"+d.date.dt.strftime("%Y%m%d")+":"+d["경주번호"].astype(str)
    if not expected.eq(d["경주키"]).all(): raise ValueError("race key inconsistent")
    r=d.groupby("경주키").agg(n=("순위","size"),nr=("순위","count"),u=("순위","nunique"),lo=("순위","min"),hi=("순위","max"),nh=("마ID","nunique"))
    integer_ranks=d["순위"].isna() | (d["순위"]%1==0)
    integer_gates=d["게이트번호"].between(1,16)&(d["게이트번호"]%1==0)
    clean_rows=integer_ranks&integer_gates&d["마ID"].notna()&d["부담중량"].between(40,80)&d["마체중"].between(0,800)
    all_clean=clean_rows.groupby(d["경주키"]).all()
    valid=r.index[r.n.between(5,16)&(r.nr==r.n)&(r.u==r.n)&(r.lo==1)&(r.hi==r.n)&(r.nh==r.n)&all_clean]
    audit={"raw_rows":len(d),"raw_races":len(keys),"state_races":len(done),"eligible_races":len(valid),"excluded_races":len(keys)-len(valid),"missing_rank":int(d["순위"].isna().sum()),"missing_win_odds":int(d["단승배당"].isna().sum()),"odds_timestamp":"UNKNOWN","place_odds":"ABSENT","trifecta_payout":"ABSENT","raw_sha256":digest(path),"state_sha256":digest(state)}
    return d[d["경주키"].isin(valid)].copy(),audit
def feature_table(d):
    d=d.sort_values(["date","경주키","게이트번호"]).reset_index(drop=True)
    d["n"]=d.groupby("경주키")["순위"].transform("size")
    d["win"]=(d["순위"]==1).astype(int); d["top3"]=(d["순위"]<=3).astype(int)
    d["rankq"]=(d["순위"]-1)/(d.n-1)
    d["gateq"]=(d["게이트번호"]-1)/(d.n-1)
    d["bw"]=d["마체중"].where(d["마체중"]>0)
    d["bw_missing"]=d.bw.isna().astype(int); d["bw"]=d.bw.fillna(0)
    d["weight"]=d["부담중량"]
    fs=["n","gateq","weight","bw","bw_missing"]
    # All history is strictly earlier than the race date. No supplied rate/previous-rank used.
    for prefix,key in [("horse","마ID"),("jockey","기수ID"),("trainer","조교사ID")]:
        k=["경마장",key]
        a=d.dropna(subset=[key]).groupby(k+["date"],as_index=False).agg(starts=("win","size"),wins=("win","sum"),places=("top3","sum"),ranks=("rankq","sum")).sort_values(k+["date"])
        for col in ["starts","wins","places","ranks"]:
            cumulative=a.groupby(k)[col].cumsum()
            a[col]=cumulative.groupby([a[x] for x in k]).shift(1).fillna(0)
        a[prefix+"_logstarts"]=np.log1p(a.starts)
        a[prefix+"_win"]=(a.wins+1)/(a.starts+10)
        a[prefix+"_top3"]=(a.places+3)/(a.starts+10)
        a[prefix+"_rank"]=(a.ranks+5)/(a.starts+10)
        names=[prefix+s for s in ["_logstarts","_win","_top3","_rank"]]
        d=d.merge(a[k+["date"]+names],on=k+["date"],how="left",validate="many_to_one")
        d[names]=d[names].fillna(dict(zip(names,[0,.1,.3,.5])))
        fs+=names
    d["baseline"]=-d.horse_rank
    d["market"]=-d["단승배당"]
    ok=d["단승배당"].between(1,9999,inclusive="left")
    d["odds_ok"]=ok.groupby(d["경주키"]).transform("all")
    d["log_odds"]=np.log(d["단승배당"].where(ok,1))
    d["odds_rankq"]=(d.groupby("경주키")["단승배당"].rank(method="min")-1)/(d.n-1)
    inv=1/d["단승배당"].where(ok,1)
    d["market_share"]=inv/inv.groupby(d["경주키"]).transform("sum")
    return d,fs
def fit(d,features,train,eligible,prefix):
    scaler=StandardScaler().fit(d.loc[train&eligible,features])
    x=scaler.transform(d[features])
    out={"features":features,"mean":scaler.mean_.tolist(),"scale":scaler.scale_.tolist(),"heads":{}}
    # Additional two heads learn the second/third finishing positions conditional on previous places removed.
    for target,mask,y in [("win",eligible,d.win),("top3",eligible,d.top3),("second",eligible&(d["순위"]>1),(d["순위"]==2).astype(int)),("third",eligible&(d["순위"]>2),(d["순위"]==3).astype(int))]:
        tr=train&mask
        m=LogisticRegression(max_iter=300,C=1,random_state=17).fit(x[tr],y[tr])
        out["heads"][target]={"coef":m.coef_[0].tolist(),"intercept":float(m.intercept_[0])}
        d.loc[eligible,prefix+target]=m.predict_proba(x[eligible])[:,1]
    return out
def metrics(d,w,p):
    a=d.sort_values(["경주키",w,"게이트번호"],ascending=[True,False,True])
    b=d.sort_values(["경주키",p,"게이트번호"],ascending=[True,False,True]).groupby("경주키").head(5)
    return {"races":int(d["경주키"].nunique()),"winner":int(a.groupby("경주키").head(1).win.sum()),"top5_all":int((b.groupby("경주키").top3.sum()==3).sum()),"top3_in_top5":int(b.top3.sum())}
def order_metrics(d,prefix):
    count=market=0
    for _,g in d.groupby("경주키",sort=False):
        g=g.sort_values("게이트번호")
        actual=tuple(g.sort_values("순위").head(3)["게이트번호"])
        nos=g["게이트번호"].to_numpy()
        pool=np.argsort(-g[prefix+"top3"].to_numpy(),kind="stable")[:5]
        # Normalize scores over remaining runners, never call them calibrated probabilities.
        w=g[prefix+"win"].to_numpy(); s=g[prefix+"second"].to_numpy(); t=g[prefix+"third"].to_numpy()
        scores=[]
        for i,j,k in itertools.permutations(pool,3):
            mass=w[i]/w.sum()*s[j]/(s.sum()-s[i])*t[k]/(t.sum()-t[i]-t[j])
            scores.append((float(mass),(int(nos[i]),int(nos[j]),int(nos[k]))))
        scores.sort(key=lambda a:(-a[0],a[1]))
        count+=actual in [a[1] for a in scores[:6]]
        market+=set(actual)==set(g.sort_values(["단승배당","게이트번호"]).head(3)["게이트번호"])
    return {"races":int(d["경주키"].nunique()),"exact_order_at6":int(count),"market_top3_six_orders":int(market)}
def main(csv_path,state_path,out):
    d,audit=load(csv_path,state_path); d,fs=feature_table(d)
    days=sorted(d.date.unique()); a=days[int(len(days)*.7)]; b=days[int(len(days)*.85)]
    train=d.date<a; val=(d.date>=a)&(d.date<b); test=d.date>=b
    eligible=pd.Series(True,index=d.index)
    history=fit(d,fs,train,eligible,"h_")
    market=fit(d,fs+["log_odds","odds_rankq","market_share"],train,d.odds_ok,"m_")
    report={"version":"3.2-research","approval":"BLOCKED","reason":"Unknown odds observation time; no payout/placed odds; no operational baseline or device regression","audit":audit,"splits":{},"scores":{}}
    for name,mask in [("train",train),("validation",val),("test",test)]:
        sub=d[mask]; report["splits"][name]={"races":int(sub["경주키"].nunique()),"rows":len(sub),"start":str(sub.date.min().date()),"end":str(sub.date.max().date())}
        if name=="train":continue
        odds=sub[sub.odds_ok]
        report["scores"][name]={"history":metrics(sub,"h_win","h_top3"),"prior_finish":metrics(sub,"baseline","baseline"),"market":metrics(odds,"market","market"),"market_research":metrics(odds,"m_win","m_top3"),"history_order":order_metrics(sub,"h_"),"market_research_order":order_metrics(odds,"m_")}
    bundle={"version":"3.2-research","approval":"BLOCKED","history":history,"market_retrospective":market,"source_sha256":audit["raw_sha256"],"training_end":report["splits"]["train"]["end"],"test_end":report["splits"]["test"]["end"]}
    out=Path(out);out.mkdir(parents=True,exist_ok=True)
    for name,obj in [("model.json",bundle),("report.json",report)]:
        if name=="report.json": report["model_sha256"]=digest(out/"model.json")
        p=out/name;tmp=p.with_suffix(".tmp");tmp.write_text(json.dumps(obj,ensure_ascii=False,indent=2,allow_nan=False),encoding="utf-8");tmp.replace(p)
    print(json.dumps(report,ensure_ascii=False,indent=2))
    return report
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("csv");p.add_argument("state");p.add_argument("out")
    a=p.parse_args();main(a.csv,a.state,a.out)
