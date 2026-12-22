---
description: Workspace rule for cv-agent direct deployment after verified changes.
---

# cv-agent Workspace Rules

## Direct Deployment After Verification
- After implementing code changes in this repository and confirming `npm run typecheck && npm test && npm run build` all pass, directly stage, commit, push to `origin/main`, and verify the GitHub Pages Actions run completes with `success` — do not pause to ask whether to deploy.
- Do not commit or push if typecheck, tests, or build fail, or during read-only alignment turns (e.g., `/in-your-own-words`).
