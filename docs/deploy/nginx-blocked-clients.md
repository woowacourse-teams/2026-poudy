# Nginx IP 차단 기록

2026-12-07에 FE Nginx의 IP 차단을 모두 풀었습니다. 다시 막아야 할 때 아래 설정을 그대로 되살리면 됩니다.

## 차단했던 대역

| 대역 | 처리 | 이유 |
| --- | --- | --- |
| `211.249.40.0/21` | 차단(403) | 네이버 클라우드 대역에서 반복 자동화 접속이 들어왔다 (`1268ae78`) |
| `211.249.46.0/24` | 차단 제외 | 위 대역 안에 있지만 막지 않았다 |

차단 대역이라도 아래 요청은 통과시켰습니다.

- User-Agent에 `naverbookmarkcrawler`가 들어간 요청: 네이버 링크 미리보기 수집기 (#1326)
- `/favicon.png`
- `/<32자리 16진수>.txt`: IndexNow 키 파일 (`cadd18f3`)

## 풀기 전 설정

`deploy/nginx/ec2-nginx.conf`의 `http` 블록:

```nginx
geo $poudy_naver_cloud_client {
    default 0;
    211.249.40.0/21 1;
    211.249.46.0/24 0;
}

map "$poudy_naver_cloud_client:$http_user_agent" $poudy_naver_cloud_blocked_agent {
    default $poudy_naver_cloud_client;
    "~*^1:.*naverbookmarkcrawler" 0;
}

map "$poudy_naver_cloud_blocked_agent:$uri" $poudy_blocked_client {
    default 0;
    "1:/favicon.png" 0;
    "~^1:/[0-9a-f]{32}\.txt$" 0;
    "~^1:" 1;
}
```

`deploy/nginx/ec2-frontend-https.conf`의 HTTPS `server` 블록, `client_max_body_size` 바로 아래:

```nginx
if ($poudy_blocked_client) {
    return 403;
}
```
