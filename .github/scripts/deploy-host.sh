#!/usr/bin/env bash
# Run deploy/compose/deploy.sh on the role's EC2 host through SSM Run Command.
# The host fetches deploy/compose and deploy/monitoring at this commit first.
# Usage: deploy-host.sh backend|frontend production|staging TAG
set -Eeuo pipefail

role="$1"
environment="$2"
tag="$3"
[[ ${role} =~ ^(backend|frontend)$ && ${environment} =~ ^(production|staging)$ ]] || exit 2
[[ ${tag} =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ && ${GITHUB_SHA} =~ ^[0-9a-f]{40}$ ]] || exit 2

name="poudy-${environment}-${role}"
mapfile -t instances < <(aws ec2 describe-instances \
    --filters "Name=tag:Name,Values=${name}" "Name=tag:Env,Values=${environment}" \
        "Name=tag:Role,Values=${role}" Name=instance-state-name,Values=running \
    --query 'Reservations[].Instances[].InstanceId' --output text | tr '\t' '\n' | sed '/^$/d')
[[ ${#instances[@]} -eq 1 ]] || {
    echo "::error::Expected one running ${name} instance, found ${#instances[@]}."
    exit 1
}
instance="${instances[0]}"

parameters="$(jq -n --arg sha "${GITHUB_SHA}" --arg repo "${GITHUB_REPOSITORY}" \
    --arg role "${role}" --arg env "${environment}" --arg tag "${tag}" '{
  executionTimeout: ["1200"],
  commands: [
    "set -euo pipefail",
    "mkdir -p /opt/poudy/repo && cd /opt/poudy/repo",
    "curl -fsSL --retry 3 https://codeload.github.com/\($repo)/tar.gz/\($sha) | tar xz --strip-components=1 --wildcards \"*/deploy/compose\" \"*/deploy/monitoring\"",
    "echo \($sha) > REVISION",
    "bash deploy/compose/deploy.sh \($role) \($env) \($tag)"
  ]}')"

command_id="$(aws ssm send-command --instance-ids "${instance}" --document-name AWS-RunShellScript \
    --comment "${role} ${environment} ${tag}" --parameters "${parameters}" \
    --query Command.CommandId --output text)"
echo "SSM command ${command_id} on ${instance} (${name})"

status=Pending
for _ in $(seq 1 120); do
    sleep 10
    status="$(aws ssm get-command-invocation --command-id "${command_id}" --instance-id "${instance}" \
        --query Status --output text 2>/dev/null || echo Pending)"
    case "${status}" in
        Pending | InProgress | Delayed) ;;
        *) break ;;
    esac
done

aws ssm get-command-invocation --command-id "${command_id}" --instance-id "${instance}" \
    --query '[StandardOutputContent, StandardErrorContent]' --output text \
    | grep -vE '^(Pulling|Waiting|Downloading|Verifying|Extracting|Pull complete|Digest|Already exists)' || true
echo "Status: ${status}"
[[ ${status} == Success ]]
