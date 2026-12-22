# PostgreSQL EC2 운영

운영과 스테이징은 각각 별도 EC2에서 [PostgreSQL 18 컨테이너](compose/database/compose.yaml)를 실행합니다.
각 호스트의 보안 그룹에서 해당 환경의 백엔드와 Data Hub만 사설망으로 5432 포트에 접속하도록 허용합니다.

| 환경 | 데이터베이스 | 백업 객체 이름 |
| --- | --- | --- |
| 운영 | `poudy_prod` | `poudy_prod-<UTC>.dump` |
| 스테이징 | `poudy_staging` | `poudy_staging-<UTC>.dump` |

## 설정과 복원

- [Compose 실행 절차](compose/README.md)에 따라 `POSTGRES_DB`와 호스트의 사설 주소
  `POUDY_DB_BIND_IP`를 설정합니다. 기본 바인딩 주소는 `127.0.0.1`입니다.
- 컨테이너는 `pgdata` 볼륨에 데이터를 저장합니다. 빈 볼륨에서 처음 시작할 때는 관리자와
  빈 DB만 만듭니다. 제품 검색 쿼리가 시간 제한을 넘지 않도록 시작 옵션으로 `jit=off`를 지정합니다.
- 복원할 때는 대상 환경과 덤프 파일을 대조하고 필요한 역할을 먼저 준비합니다.
  복원 뒤에는 테이블별 행 수와 시퀀스, 객체 소유자, 백엔드와 Data Hub의 접속 권한을 확인합니다.
  DB 수준의 권한도 별도로 확인합니다. 앱을 재배포해도 DB 변경은 되돌아가지 않습니다.

## 백업

각 DB 호스트의 `poudy-db-backup.timer`가 매일 한국 시각 05:00에 백업을 실행합니다.
호스트가 꺼져 있을 때 놓친 작업은 다시 시작할 때 실행합니다(`Persistent=true`).
백업 서비스는 실행 중인 PostgreSQL 컨테이너의 `POSTGRES_USER`와 `POSTGRES_DB`로 접속합니다.
컨테이너에서 `pg_dump -Fc`로 덤프를 만들고 `pg_restore --list`로 목록을 검사합니다.
`s3://poudy-storage/poudy/backup/`에 업로드합니다.
스크립트는 덤프 생성, 목록 검사, 업로드 중 어느 단계에서 실패하더라도 종료할 때 이번 실행에서 만든 임시 파일을 지웁니다.
업로드에 실패하면 원인을 해결한 뒤 `sudo systemctl start poudy-db-backup.service`로 백업을 다시 실행합니다.
목록 검사만으로는 복원 여부를 알 수 없으므로 복원 검증에는 격리된 DB를 사용합니다.

스크립트와 타이머는 [`compose/database`](compose/database)에서 관리합니다. DB 호스트는 GitHub Actions
배포 대상이 아니므로, 새 호스트를 만들거나 파일을 바꾸면 직접 설치합니다.
호스트에 AWS CLI를 설치하고, EC2 역할에 백업 경로 쓰기 권한을 줍니다.

```bash
cd /opt/poudy/repo/deploy/compose/database
sudo install -m 0750 poudy-db-backup /usr/local/sbin/poudy-db-backup
sudo install -m 0644 systemd/* /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now poudy-db-backup.timer
```

## 운영 확인

대상 DB 호스트에서 컨테이너 상태와 마지막 백업 결과를 확인합니다.
S3 조회에는 해당 접두사의 객체 목록을 읽을 권한이 필요합니다.

```bash
cd /opt/poudy/repo/deploy/compose/database
sudo docker compose ps
sudo docker compose exec -T postgres sh -c 'pg_isready -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
systemctl list-timers --all poudy-db-backup.timer --no-pager
sudo systemctl show -p Result -p ExecMainStatus poudy-db-backup.service
sudo journalctl -u poudy-db-backup.service -n 100 --no-pager
aws s3 ls s3://poudy-storage/poudy/backup/ --region ap-northeast-2
```

서버 로그는 호스트의 `/var/log/postgresql/postgresql-%a.log`에 기록합니다.
요일마다 파일을 바꾸고 일주일 뒤 같은 파일을 비웁니다. [Alloy](monitoring/README.md)가 로그를 걸러 Loki로 보냅니다.
