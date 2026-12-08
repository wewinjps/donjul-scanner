#!/usr/bin/env bash
# 돈줄스캐너 웹(PWA) → GitHub Pages 배포. 저장소(wewinjps/donjul-scanner)가 이미 있어야 합니다.
set -euo pipefail
cd "$(dirname "$0")"

REPO="wewinjps/donjul-scanner"
REMOTE="https://github.com/${REPO}.git"

echo "── 빌드 (피클 미니앱 원본 → 정적 웹)"
python3 build.py

touch .nojekyll
[ -d .git ] || git init -q -b main
git add -A
git -c user.email="wewinjps@users.noreply.github.com" -c user.name="wewinjps" \
    commit -m "${1:-돈줄스캐너 v1.1.0 — 웹(PWA) 배포}" || true

if ! git remote get-url origin >/dev/null 2>&1; then
  git remote add origin "$REMOTE"
else
  git remote set-url origin "$REMOTE"
fi
git branch -M main
# 이 폴더가 사이트의 전부다. 저장소에 다른 이력이 있어도 이 화면을 정본으로 올린다.
git push -u origin main --force

echo "── GitHub Pages 활성화 (main · / )"
gh api -X POST "repos/${REPO}/pages" -f "source[branch]=main" -f "source[path]=/" >/dev/null 2>&1 \
  || gh api -X PUT "repos/${REPO}/pages" -f "source[branch]=main" -f "source[path]=/" >/dev/null 2>&1 \
  || echo "   (Pages API 권한이 없습니다 — 저장소 Settings → Pages → Source: main / (root) 를 직접 저장하세요)"

echo "푸시 완료 → https://wewinjps.github.io/donjul-scanner/  (Pages 빌드 1~2분)"
