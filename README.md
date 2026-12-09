# PROHorse E — RaceOn ML v3.1 Research

> **상태: LIMITED / 연구용 학습 엔진 구현·학습 완료, 실전 운영 승인 BLOCKED.**
> OpenAI API 없이 작동하는 Python 기반 경마 데이터 학습 및 사후 예측 성능 검증 프로젝트입니다. 기존 RaceOn(infoapp) 예측 엔진을 유지하고 별도의 연구 엔진을 추가합니다. 적중·수익을 보장하지 않습니다.

## 1. 프로젝트 개요

- 기반 앱: RaceOn / `infoapp` (Python + Flask + Web, Termux 지원).
- 연구 모델 버전: `3.1-research.1`; 기존 앱 수정본 기반.
- 적용 명세: APP Execution Verification v1.0, PROHorse Master Prompt v3.0.
- 목적: 과거 데이터로 실제 학습한 모델의 후보 선정과 착순 평가를 분리하고, 시간순 표본 외 시험으로 성능을 확인합니다. 신규 데이터 확보 시 재학습 후보를 만들어 비교합니다.
- 배당 연구: 확정 삼쌍승 200~700배 및 1,000배 이상을 별도 **사후 평가군**으로 관리합니다. 현재 데이터에는 배당이 없어 해당 구간 학습 성능은 검증되지 않았습니다.
- ARI Gateway는 별도 프로젝트입니다. 이 앱의 학습·추론에 OpenAI API, API 키 또는 ARI Gateway는 필요하지 않습니다.

## 2. 구현 구조

```text
과거 경주 결과 인덱스 + (선택) 검증된 T-5 시장자료
    └─ 데이터 검사 / 시간순 특징 생성 / 학습·검증·시험 분리
        └─ NumPy 기반 3단계 조건부 순위 모델 실제 학습
            ├─ model.json (가중치, 표준화 계수, 버전)
            ├─ report.json (성능·원천 해시·승인 상태)
            ├─ test_detail.json (경주별 시험 결과)
            └─ held_races.json (보류 경주)
                └─ Flask 별도 연구 화면 / 사후 평가
```

기존 앱의 출전표 PDF 처리, 배당 입력, 결과 입력 및 기록 관리는 유지됩니다. 기존 엔진의 모델과 신규 연구 모델은 서로 다릅니다. 연구 엔진이 기존 엔진을 자동 교체하지 않습니다.

| 경로 (`infoapp/` 기준) | 기능 |
|---|---|
| `Happ.py`, `app.py` | 기존 웹 앱 진입점; Termux는 Happ.py 실행 |
| `predict.py`, `numpy_gbm.py`, `finish_order_engine.py` | 기존 예측·착순 엔진 |
| `train.py`, `build_features*.py`, `convert_models.py` | 기존 모델 학습 및 변환; 별도 원천자료 필요 |
| `entry_parser.py`, `kra_autofill.py` | 출전표 처리 및 자료 보조 기능 |
| `research_ml.py` | 신규 데이터 검사, 특징 생성, 학습, 표본 외 시험 |
| `research_web.py`, `research_capture.py` | 연구 화면 API 및 T-5 사용자 입력 저장 |
| `static/ml_research.html`, `static/ml_research.js` | 신규 연구 화면 |
| `data/race_index.tsv.gz` | 동봉 과거 착순 인덱스 |
| `data/research_ml/` | 신규 모델 및 학습·시험 산출물 |
| `research_market_template.csv` | 배당 학습용 입력 양식 |
| `test_research_ml.py`, `test_finish_order.py` | 신규 연구 및 기존 착순 시험 |
| `update_ml_termux.sh`, `patch_ml.py` | 기존 설치 백업 및 연구 모듈 적용 |
| `run_termux.sh`, `requirements.txt` | 실행 및 의존성 |
| `ML_UPGRADE_GUIDE.md`, `ML_VERIFICATION.md` | 상세 설치·운영 및 이전 검증 증거 |
| `README.md` | 기존 앱 README (원본 보존) |

## 3. 실제 학습 데이터 및 방법

동봉 인덱스는 2024-01-05~2026-08-23 기간 59,523행, 5,701경주입니다. 72경주는 불완전·비유일 착순(68경주) 또는 잘못된 행(4경주 포함)으로 보류하고 5,629경주를 사용했습니다. 원본 공식 출전 명단, 원천 자료의 독립 검증은 미완료입니다.

| 구간 | 경주 수 | 기간 |
|---|---:|---|
| 학습 | 3,951 | 2024-01-05~2025-11-14 |
| 검증 | 837 | 2025-11-15~2026-04-05 |
| 최종 시험 | 841 | 2026-04-10~2026-08-23 |

날짜 기준 70/15/15% 분리입니다. 같은 날짜 및 미래 이력은 특징에 넣지 않습니다. 이전 날짜에 발생한 실제 이력은 해당 평가 시점에서 사용할 수 있습니다. 마번, 출전수, 경마장, 과거 출전 횟수와 휴양 기간, 최근 1~4회 착순, 최근 평균·입상·우승 기록, 같은 경마장 성적 등 20개 특징을 사용합니다. 거리 보정 자료가 없어 주파시간은 특징으로 사용하지 않았습니다. 시장자료 모드에서는 28개 특징을 사용하도록 구현되어 있으나 실제 학습은 미실행입니다.

- 1·2·3착 조건부 선택 모델을 NumPy BFGS로 학습합니다. `P(i,j,k)=P(i)×P(j|i)×P(k|i,j)` 구조로 동일 마필 중복을 제외합니다.
- L2 정규화 0.01 및 0.05를 검증 구간 로그손실로 비교하여 0.01을 선택했습니다. 시험 구간은 선택에 사용하지 않았습니다.
- 전체 순서 결합 질량에서 5두 동시 포함 질량을 계산하고, 후보 5두 내 60개 순열을 별도로 평가합니다. 이 질량은 실세계 보정 확률과 동일하지 않습니다.
- 최종 배당 및 착순은 해당 경주의 사전 입력으로 사용하지 않습니다. 데이터 누출과 과적합을 추가 검증해야 합니다.

## 4. 동봉 학습 보고서의 시험 결과

다음은 `data/research_ml/report.json` 및 `ML_VERIFICATION.md`에 저장된 이전 실제 학습 결과입니다. 이번 README 작성 과정에서 모델을 재학습한 것은 아닙니다.

| 모델 (동일 841경주) | 우승마 일치 | 5두에 실제 1~3착 모두 포함 | 정확한 순서@6 |
|---|---:|---:|---:|
| 신규 조건부 ML | 224 (26.63%) | 254 (30.20%) | 58 (6.90%) |
| 최근착순 + 동일 조합 탐색 | 212 (25.21%) | 221 (26.28%) | 52 (6.18%) |
| 최근착순 + 상위3두 6순열 | 212 | 223 | 47 |
| 균등점수 (고정 동률) | 91 | 94 | 13 |

`순서@6`은 실제 1·2·3착 순서가 시험 당시의 평가 대상 6개 순열에 포함된 경주 수입니다. 5두 포함률과 다른 지표입니다. 위 수치는 사전 시장배당이 없는 역사 자료에서의 연구 결과이며 실전 구매 성과가 아닙니다.

최근착순+동일 조합 탐색 대비 날짜 단위 부트스트랩 2,000회 결과: 우승마 +1.43%p (95% 구간 -0.59~+3.54), 5두 완전 포함 +3.92%p (+0.91~+6.91), 순서@6 +0.71%p (-0.76~+2.18). 우승마 및 순서@6의 개선은 확정할 수 없습니다. 시장 인기순 기준 및 기존 앱의 동일 조건 비교는 미완료입니다.

## 5. 설치 및 실행 (Termux)

기존 서버를 Ctrl+C로 종료하십시오. 신규 앱 ZIP을 다운로드 폴더에 두고 실행합니다. 파일명은 실제 저장된 이름으로 맞추십시오. 아래 예시는 README 포함 패키지 `PROHorse_E_v31_GitHub.zip` 기준입니다.

```bash
termux-setup-storage
pkg install unzip -y
mkdir -p ~/prohorse_ml_v31
unzip -o ~/storage/downloads/PROHorse_E_v31_GitHub.zip -d ~/prohorse_ml_v31
cd ~/prohorse_ml_v31/infoapp
bash update_ml_termux.sh ~/infoapp
cd ~/infoapp
bash run_termux.sh
```

기존 앱 설치가 없는 경우 업데이트 스크립트는 차단됩니다. 새 환경에서는 압축 해제된 `infoapp`에서 의존성을 설치하고 직접 실행하는 방법을 검토하십시오. 전체 신규 설치 및 실기기 동작은 아직 검증되지 않았습니다.

기존 `run_termux.sh`는 Python의 `flask`, `numpy`, `pandas`, `pdfplumber`를 확인합니다. 부족하면 스크립트에 표시되는 설치 안내를 사용합니다.

```bash
pkg install python python-numpy python-pandas
python -m pip install flask pdfplumber
```

`requirements.txt`에는 선택 의존성 `pytesseract`, `scikit-learn`도 있습니다. 기존 기능에 필요할 수 있으며 신규 연구 모델 학습에는 NumPy를 사용합니다.

- 기본 주소: `http://127.0.0.1:8000/`
- 연구 화면: `http://127.0.0.1:8000/ml`
- 저장한 T-5 사용자 제출 JSON 조회: `http://127.0.0.1:8000/api/ml/captures`

업데이트는 기존 `Happ.py`, `static/index.html`, `static/app.js`에 통합 패치를 적용합니다. 적용 전에 앵커 확인 및 `~/infoapp.backup.ml.<timestamp>` 백업 생성. 기존 모델·DB·기록을 보존하며 백업 위치를 출력합니다. 실패 시 앱을 종료하고 표시된 백업에서 복원하십시오. 임의로 백업을 삭제하지 마십시오.

## 6. 연구 재학습

```bash
cd ~/infoapp
python research_ml.py --output data/research_ml_candidate
```

새 후보 모델과 보고서는 별도 디렉터리에 저장됩니다. 기존 `data/research_ml/`의 배포 연구 모델을 즉시 덮어쓰지 마십시오. 데이터/모델 해시, 특징 스키마, 신규 기간 시험 및 검증 기준을 대조한 후 교체 여부를 결정합니다. 신규 연구 모델은 JSON 저장 방식이며 기존 앱에는 pickle 모델도 있습니다. 신뢰할 수 없는 외부 pickle을 열지 마십시오.

## 7. 배당 및 신규 자료 스키마

현재 원천에는 과거 T-5 단승·연승 및 공식 확정 삼쌍승 배당이 없습니다. 기존 앱의 대규모 학습용 `actual_v2.jsonl`, `features.pkl`도 포함되지 않았습니다.

확장 결과 인덱스: `data/research_ml_inputs/race_index.tsv.gz` (UTF-8, 탭 구분, 헤더 없음, # 주석 허용).

```text
YYYYMMDD  venue  race_no  horse_no  horse_id  finish_rank  finish_time
```

실제 구분자는 탭입니다. `venue`는 서/부/제/영, `horse_id`의 선행 0을 보존하며 시간 단위는 초입니다. 5~16두의 고유 마번·ID 및 유일하고 완전한 1~N착을 검사합니다. 불완전·동착·중복 충돌 경주는 보류합니다.

시장 자료: `data/research_ml_inputs/market_t5.csv`.

```csv
date,venue,race_no,horse_no,win_odds,place_odds,observed_at,scheduled_at,odds_source,trifecta_payout,payout_source
```

동일 경주의 모든 출전마는 동일한 관측시각·예정시각·출처를 사용합니다. ISO 8601 시간대 포함. 예정 출발 5분30초 전~5분 전의 자료만 허용합니다. 최종 배당을 사전 배당으로 대체하지 않습니다. 확정 삼쌍승 배당은 배수 단위로 동일 경주에 동일 값과 출처를 기록하거나 모두 공란으로 둡니다. 입력 출처의 공식성은 별도로 확인하십시오.

```bash
python research_ml.py \
  --index data/research_ml_inputs/race_index.tsv.gz \
  --market data/research_ml_inputs/market_t5.csv \
  --output data/research_ml_candidate
```

매칭된 경주만 사용하고 각 데이터 구간 최소 100경주(기술적 하한)를 요구합니다. 이는 통계적 충분성을 보장하지 않습니다. 확정 배당은 사후 그룹만 구분합니다.

| 사후 평가 구간 | 현재 검증 상태 |
|---|---|
| 200배 미만 | 배당 자료 없음 |
| 200~700배 (포함) | 배당 자료 없음 |
| 700배 초과~1,000배 미만 | 배당 자료 없음 |
| 1,000배 이상 | 배당 자료 없음 |

특정 순열의 사전 배당은 단승·연승만으로 확정할 수 없습니다. 실제 해당 시점 조합별 삼쌍승 시장 자료와 독립 평가가 필요합니다. 수익 및 적중 보장 없음.

T-5 저장은 사용자 제출 기록이며 공식 관측 인증이 아닙니다. `UNVERIFIED_USER_SUBMISSION`으로 저장되며 공식 자료와 대조 후 학습에 반영하십시오. 동일 경주 중복·사후 입력은 차단합니다. 신규 결과 입력이 즉시 모델 재학습을 의미하지 않습니다.

## 8. 시험 및 운영 제한

```bash
cd ~/infoapp
python -m unittest test_research_ml.py
python -m unittest test_finish_order.py
```

이전 동봉 검증 보고서: 신규 11개 중 10 PASS / 웹 통합 1 SKIP(Flask 설치 실패); 기존 착순 시험 7/7 PASS; 기존 `test_order_joint.py` 시간 제한 미완료; 전체 회귀 미실행. Python 및 JS 구문 검사, 백업/패치/데이터 보존 시험은 이전 보고서상 PASS입니다. 이번 README 작성에서는 이를 재실행하지 않았습니다.

- 웹서버 전체 통합·태블릿 실기기·UI 렌더링: 미검증.
- 공식 자료 W1~W7 및 G1~G5, 최신 출전 상태, 실제 시장 기준선: 미검증.
- 원천 마지막 날짜 2026-08-23. 최신성 제한 30일(연구용 설계 가정), 마필 식별/해시/입력 시점 불일치 등의 경우 연구 추론이 차단됩니다. 현재 시점에는 최신 원천 갱신이 필요합니다.
- 모델 및 보고서가 `BLOCKED`인 상태는 의도된 연구 상태입니다. 차단을 우회하거나 기존 앱의 운영 승인으로 해석하지 마십시오.

## 9. GitHub 등록 및 이력 관리

이 파일은 GitHub 저장소 최상위 `README.md`로 사용하십시오. 앱 코드는 `infoapp/`에 둡니다. 기존 `AI-GROUP`에는 ARI 에이전트와 경마 데이터 관리 문서가 있으나, 마지막 직접 확인에서 PROHorse E 앱은 등록되지 않았습니다. 이 패키지는 사용자가 직접 업로드하는 용도로 준비했으며 원격 커밋은 이번에 만들지 않았습니다.

**주의:** `AI-GROUP`은 공개 저장소입니다. 별도 비공개 저장소(예: `PROHorse-E`) 또는 검토된 전용 경로를 권장합니다. 압축을 풀기 전에 개발자 정보, 출전표/이력, 모델·데이터의 배포권한, 개인 정보, API 키 및 DB 등을 점검하십시오. 기존 ZIP을 그대로 보존한 패키지이므로 공개 전 검수 및 정제는 별도입니다. 기존 `infoapp/.gitignore`를 확인하고 인증정보, 사용자 기록, 로컬 캐시·DB 등을 커밋하지 마십시오. 라이선스 및 원천 데이터의 재배포 허용 여부는 미확인입니다. 공개 저장소라는 사실만으로 오픈소스 라이선스가 부여되지는 않습니다.

GitHub 웹에서 새 저장소를 만들고 **Add file → Upload files**로 압축을 푼 `README.md`와 검토된 `infoapp/` 파일을 등록하십시오. 전체 ZIP을 파일 하나로 등록하면 소스는 웹에서 개별 조회되지 않습니다. 파일별 등록 후 Commit changes 및 원격 파일 트리를 확인하십시오. 기존 ARI 코드를 덮어쓰지 마십시오.

## 10. 차기 개발 승인 기준

1. 최신 공식 경주 원천과 동일 시점 단승·연승, 확정 배당 확보 및 출처 검증.
2. 시장 입력 누출 검사와 동일 경주 집합 시장 기준선·기존 엔진 비교.
3. 사후 배당군 표본수와 불확실성 평가; 신규 기간 독립 시험.
4. 전체 회귀·Flask 통합·Termux 실기기 시험 및 W1~W7/G1~G5 검증.
5. 실제 결과·커밋·해시·산출물 보존 및 승인 전후 이력 관리.

**현재 결론:** 연구 엔진과 실제 학습 산출물은 포함되어 있으나 정식 운영 및 배당 특화 성능은 승인하지 않습니다.
