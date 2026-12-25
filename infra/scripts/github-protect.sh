#!/usr/bin/env bash
# =============================================================================
# Đợt 6 (T1, #25) – cấu hình GitHub sau khi push: branch protection `main` + environments deploy. CHỈ chạy khi chủ dự án đồng ý
# (thay đổi cấu hình repo). Mặc định IN lệnh (dry-run); `APPLY=1` mới gọi API.
#
#   infra/scripts/github-protect.sh <owner/repo> [reviewer-login,...]          # xem trước
#   APPLY=1 infra/scripts/github-protect.sh <owner/repo> alice,bob             # áp dụng (cần gh đăng nhập quyền admin repo)
#   E2E_REQUIRED=1 …                                                           # thêm job E2E vào required checks (sau ≥ 3 lượt xanh liên tiếp)
#
# Required checks = tên job trong .github/workflows/ci.yml (mục `name:`).
# =============================================================================
set -euo pipefail

REPO="${1:?Dùng: github-protect.sh <owner/repo> [reviewers]}"
REVIEWERS="${2:-}"
APPLY="${APPLY:-0}"
command -v jq > /dev/null || { echo "✗ Cần jq (sudo apt install jq / brew install jq)" >&2; exit 127; }

checks=('Lint · Typecheck · Unit' 'Integration · db:diff · api:diff · Build' 'Security (gitleaks · audit · semgrep · trivy)' 'Observability as code (promtool · amtool · dashboards)')
[[ "${E2E_REQUIRED:-0}" == "1" ]] && checks+=('E2E (Playwright, API giả lập)')

run() {
  if [[ "$APPLY" == "1" ]]; then "$@"; else printf '[dry-run]'; printf ' %q' "$@"; printf '\n'; fi
}

contexts="$(printf '%s\n' "${checks[@]}" | jq -R . | jq -s .)"
protection="$(jq -n --argjson ctx "$contexts" '{
  required_status_checks: { strict: true, contexts: $ctx },
  enforce_admins: true,
  required_pull_request_reviews: { required_approving_review_count: 1, dismiss_stale_reviews: true, require_code_owner_reviews: false },
  restrictions: null,
  required_linear_history: true,
  allow_force_pushes: false,
  allow_deletions: false,
  required_conversation_resolution: true
}')"

echo "==> Branch protection main ($REPO): ${#checks[@]} required checks"
if [[ "$APPLY" == "1" ]]; then
  printf '%s' "$protection" | gh api -X PUT "repos/$REPO/branches/main/protection" --input - > /dev/null
else
  echo "[dry-run] gh api -X PUT repos/$REPO/branches/main/protection --input <<< $protection"
fi

# Environments (deploy-staging.yml / deploy-production.yml): *-plan không reviewer; staging 1 reviewer; production ≥ 2 + chặn tự duyệt
reviewer_ids='[]'
if [[ -n "$REVIEWERS" && "$APPLY" == "1" ]]; then
  reviewer_ids="$(IFS=','; for u in $REVIEWERS; do gh api "users/$u" --jq '{type: "User", id: .id}'; done | jq -s .)"
fi
for env in staging-plan staging production-plan production; do
  case "$env" in
    *-plan) body='{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' ;;
    staging) body="$(jq -n --argjson r "$reviewer_ids" '{reviewers: ($r | .[0:1]), deployment_branch_policy: {protected_branches: false, custom_branch_policies: true}}')" ;;
    production) body="$(jq -n --argjson r "$reviewer_ids" '{reviewers: $r, prevent_self_review: true, wait_timer: 0, deployment_branch_policy: {protected_branches: false, custom_branch_policies: true}}')" ;;
  esac
  echo "==> Environment $env"
  if [[ "$APPLY" == "1" ]]; then
    printf '%s' "$body" | gh api -X PUT "repos/$REPO/environments/$env" --input - > /dev/null
  else
    echo "[dry-run] gh api -X PUT repos/$REPO/environments/$env --input <<< $body"
  fi
  # Chỉ tag v* (production, *-plan) – staging thêm main
  run gh api -X POST "repos/$REPO/environments/$env/deployment-branch-policies" -f name='v*' -f type=tag
  if [[ "$env" == staging* ]]; then
    run gh api -X POST "repos/$REPO/environments/$env/deployment-branch-policies" -f name=main -f type=branch
  fi
done
echo "✓ Xong (${APPLY/0/dry-run})"
