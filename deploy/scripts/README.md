# 배포 보조 스크립트

호스트 준비와 배포 절차는 [EC2용 Docker Compose 배포](../compose/README.md)에 있습니다.
이 디렉터리에는 이미지 빌드와 운영 점검에 쓰는 스크립트만 둡니다.

| 파일 | 쓰는 곳 |
| --- | --- |
| `package-frontend.sh`, `copy-tree.js`, `verify-frontend-artifact.js` | 프론트 이미지 빌드 때 Next.js standalone 산출물을 만들고 검증합니다. |
| `package-storybook.sh` | 프론트 이미지 빌드 때 디자인 시스템 Storybook 정적 파일을 만듭니다. |
| `lib/frontend-site.sh`, `lib/frontend-certificate.sh` | 프론트 이미지 빌드와 Nginx 컨테이너 시작 때 환경별 도메인과 인증서 범위를 읽습니다. |
| `measure-build.sh` | 명령의 실행 시간, CPU 시간, 최대 RSS를 기록합니다. |
| `report-google-crawls.py` | Google 공식 IP 범위와 Nginx 로그를 대조합니다. |

## 백엔드 HEIC 런타임

백엔드 이미지(`deploy/docker/backend/Dockerfile`)는 Amazon Linux 2023의 `libheif-tools`, `libde265`,
`util-linux`를 설치합니다. `prlimit`은 `util-linux-core`에 들어 있지 않습니다.
이미지를 만들 때 `/usr/bin/heif-convert`와 `/usr/bin/prlimit`이 실행 가능한지도 확인하므로,
의존성이 준비되지 않으면 빌드가 실패합니다.

운영에서는 다음을 확인합니다.

1. Amazon Linux 보안 공지와 RPM changelog·빌드 정보로 현재 `libheif`·HEVC 디코더 패키지에
   필요한 보안 수정이 backport되었는지 확인합니다. 배포판은 버전 문자열을 그대로 두고
   패치를 역이식할 수 있으므로 upstream semver만으로 승인하지 않습니다.
2. OS 패키지가 제공하는 `libheif`·`libde265` LGPL 고지와 소스 제공 경로를 보존합니다.
   애플리케이션은 해당 바이너리를 번들하거나 링크하지 않고 OS 실행 파일로만 호출합니다.
3. 오픈소스 라이선스가 HEVC/H.265 특허권을 허여하는 것은 아니므로 서비스 국가·제공
   방식·사업 범위에 맞는 특허 정책을 조직에서 별도로 확인합니다.
4. 백엔드 컨테이너에서 다음 두 파일을 실행할 수 있는지 확인합니다.

```bash
test -x /usr/bin/prlimit
test -x /usr/bin/heif-convert
```
