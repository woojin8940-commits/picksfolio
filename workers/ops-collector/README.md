# 매출 수집 로봇 (쇼핑몰 운영실)

브랜드가 "채널 연결"에서 넣은 무신사 · 에이블리 로그인, 지그재그 API 키로 매일 매출을 가져와
`통합 매출` 화면을 채운다.

## 지금 상태

- 웹 쪽(연결 저장 · 암호화 · 매출 화면 · 로봇 API)은 완성.
- 채널 어댑터(`adapters.mts`)는 **아직 비어 있다.** 실제 판매자 계정으로 화면 구조를 확인한 뒤 채운다.
  그 전까지 로봇은 해당 연결을 건너뛰고 상태도 바꾸지 않는다.

## 실행에 필요한 것

| 환경변수 | 어디에 | 설명 |
|---|---|---|
| `OPS_CHANNEL_KEY` | Netlify + 로봇 서버 | 32바이트 키(base64 44자). 연결 정보 암호화 키. **VITE_ 금지** |
| `OPS_WORKER_TOKEN` | Netlify + 로봇 서버 | 로봇 API 비밀 토큰 |
| `PICKS_BASE_URL` | 로봇 서버 | 예: `https://picks-folio.com` |

키 만들기: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`

로봇 서버(브라우저를 띄울 수 있는 작은 서버)에서:

```bash
npm i -D playwright && npx playwright install chromium
npx tsx workers/ops-collector/collector.mts   # cron: 매일 05:00
```

## 지키는 것

- 비밀 값 · 쿠키 · 응답 원문은 로그에 남기지 않는다.
- 구매자 정보는 읽지 않는다.
- 보안문자 · 문자 인증이 뜨면 풀지 않고 멈추고, 대표에게 다시 연결을 안내한다.
- 연결 하나당 하루 1번만 로그인한다.
