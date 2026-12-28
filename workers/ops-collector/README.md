# 매출 수집 로봇 (쇼핑몰 운영실)

브랜드가 "채널 연결"에서 넣은 무신사 · 에이블리 로그인, 지그재그 API 키로 매일 매출을 가져와
`통합 매출` 화면을 채운다.

> **보류 (2026-12-29):** 무신사 · 에이블리 · 지그재그 모두 판매자용 API(무신사 API 인증키 · 에이블리 API Token ·
> 지그재그 Access/Secret Key)가 있다는 것을 확인했다. 그래서 로그인 정보를 받아 로봇이 화면을 읽는 방식은 쓰지 않는다.
> 화면에서 비밀번호 입력을 없앴고, 직접 API 수집 틀은 `netlify/functions/_shared/ops-market-api.mts` 에 있다
> (API 문서를 받으면 어댑터만 채운다). 이 로봇은 API 가 끝내 없는 채널이 생길 때를 위해 남겨 둔다.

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
