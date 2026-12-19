# 🎈 은솔이의 우리 동네 나들이

서초동에서 차로 2시간 안에 갈 수 있는 88개 지자체의 어린이 체험, 축제, 도서관, 공공예약 소식을 모아 보는 가족용 홈페이지예요.

- **매일 07:00 (KST)** 에 GitHub Actions가 Gemini API(Google 검색 연동)로 새 소식을 모아서 `data/activities.json`을 갱신해요.
- 갱신된 내용은 바로 **GitHub Pages**에 배포돼요.
- 빌드 도구가 필요 없는 순수 HTML·CSS·JS예요.

## 폴더 구성

| 경로 | 설명 |
|---|---|
| `index.html`, `styles.css`, `app.js` | 홈페이지 |
| `data/regions.json` | 서초동 2시간권 88개 지자체 목록 (소요시간, 공식 포털) |
| `data/activities.json` | 매일 자동 갱신되는 활동 데이터 |
| `assets/` | 일러스트 |
| `scripts/update_activities.mjs` | 매일 아침 수집 스크립트 (Gemini API) |
| `scripts/validate_data.mjs` | 데이터 형식 검사 |
| `.github/workflows/daily-update.yml` | 자동 수집 + 배포 워크플로 |
| `server.mjs`, `start_eunsol.bat` | PC에서 미리보기 (더블클릭) |

## 처음 한 번만 설정

1. **Gemini API 키 발급:** [Google AI Studio](https://aistudio.google.com/apikey)에서 발급해요.
2. **키 등록:** 저장소의 **Settings → Secrets and variables → Actions → New repository secret**에서
   - Name: `GEMINI_API_KEY`
   - Secret: 발급받은 키
3. **Pages 설정:** **Settings → Pages → Build and deployment → Source**를 **GitHub Actions**로 바꿔요.
4. **첫 실행:** **Actions → 매일 아침 나들이 소식 업데이트 & 배포 → Run workflow**를 눌러요.

### 선택: 다른 모델 쓰기

실행할 때마다 이 API 키로 쓸 수 있는 최신 Flash 모델을 자동으로 골라요. 실패하면 다음 Flash → Flash-Lite 순서로 다시 시도해요.
모델을 바꾸려면 **Settings → Secrets and variables → Actions → Variables**에 `GEMINI_MODEL`을 추가하면 돼요.

## 수집 규칙

- 지역을 9개 권역으로 나눠 하루 9번 호출해요. 무료 등급의 검색 연동 한도 안에서 충분해요.
- 다음 항목은 버려요.
  - 목록에 없는 지역
  - 이미 끝난 행사
  - 형식이 틀린 항목
- 링크가 열리지 않으면 그 지자체의 공식 포털 주소로 바꿔요.
- 이미 있는 행사는 날짜, 요금, 예약 방법이 바뀌었을 때만 갱신해요. 직접 다듬은 문구는 그대로 둬요.
- 끝난 행사는 매일 아침 자동으로 정리돼요.
- Gemini 호출이 모두 실패하면 어제 데이터를 그대로 둬요. 이때 워크플로가 실패로 표시되고 GitHub가 메일로 알려줘요.

## PC에서 미리보기

`start_eunsol.bat`을 더블클릭하면 브라우저가 열려요. Node.js가 설치되어 있어야 해요.
최신 데이터를 받으려면 먼저 `git pull`을 해 주세요.

> 운영 시간, 요금, 예약 조건은 바뀔 수 있어요. 출발 전에 공식 홈페이지에서 꼭 다시 확인해 주세요.
