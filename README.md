# 🎈 은솔이의 우리 동네 나들이

서초동에서 차로 2시간 안에 갈 수 있는 88개 지자체의 어린이 체험, 축제, 도서관, 공공예약 소식을 모아 보는 가족용 홈페이지예요.

- **매일 아침 07:00 (KST) 무렵** Claude 예약 작업이 지자체·공공기관 공식 페이지를 웹 검색으로 확인해서 `data/activities.json`을 갱신해요.
- 갱신 내용이 `main`에 올라가면 GitHub Actions가 데이터를 검증한 뒤 **GitHub Pages**에 다시 배포해요.
- 빌드 도구가 필요 없는 순수 HTML·CSS·JS예요.

## 폴더 구성

| 경로 | 설명 |
|---|---|
| `index.html`, `styles.css`, `app.js` | 홈페이지 |
| `data/regions.json` | 서초동 2시간권 88개 지자체 목록 (소요시간, 공식 포털) |
| `data/activities.json` | 매일 자동 갱신되는 활동 데이터 |
| `assets/` | 일러스트 |
| `scripts/merge_activities.mjs` | 오늘 조사할 지역 뽑기(`--plan`), 후보 검사·합치기(`--apply`), 끝난 행사 정리(`--cleanup`) |
| `scripts/validate_data.mjs` | 데이터 형식 검사 |
| `.github/workflows/daily-update.yml` | 검증 + GitHub Pages 배포 워크플로 |
| `server.mjs`, `start_eunsol.bat` | PC에서 미리보기 (더블클릭) |

## 매일 업데이트 방식

1. `node scripts/merge_activities.mjs --plan`을 실행해 오늘 조사할 지자체 약 30곳을 뽑아요. 88곳을 3일에 걸쳐 한 바퀴 돌아요.
2. Claude가 각 지역의 공식 페이지에서 오늘부터 90일 안에 열리는 어린이·가족 프로그램을 찾아 `candidates.json`으로 정리해요.
3. `node scripts/merge_activities.mjs --apply candidates.json`을 실행해요. 스크립트가 아래 일을 해요.
   - 목록에 없는 지역, 이미 끝난 행사, 형식이 틀린 후보를 걸러내요.
   - 같은 행사는 날짜·요금·예약 방법·링크만 갱신해요. 직접 다듬은 문구는 그대로 둬요.
   - 끝난 행사를 정리하고 `meta.lastUpdated`를 바꿔요.
4. `node scripts/validate_data.mjs`로 검사한 뒤 커밋하고 push해요. 그러면 GitHub Pages가 자동으로 다시 배포돼요.

손으로 고치고 싶을 때는 `data/activities.json`을 직접 고쳐서 커밋해도 돼요. 배포 전에 검증 단계가 한 번 더 확인해요.

## PC에서 미리보기

`start_eunsol.bat`을 더블클릭하면 브라우저가 열려요. Node.js가 설치되어 있어야 해요.
최신 데이터를 받으려면 먼저 `git pull`을 해 주세요.

> 운영 시간, 요금, 예약 조건은 바뀔 수 있어요. 출발 전에 공식 홈페이지에서 꼭 다시 확인해 주세요.
