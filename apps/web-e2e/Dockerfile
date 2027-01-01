# Single source of truth for the E2E container image. It lives in the
# web-e2e project so that changing it makes "nx affected" rerun e2e.
# Never built: the CI job reads this FROM line and runs the e2e job inside
# that image.
# Dependabot (docker ecosystem) bumps tag and digest here. The tag must
# match the exact @playwright/test version in package-lock.json, which
# .github/scripts/check-playwright-image.mjs enforces in CI.
FROM mcr.microsoft.com/playwright:v1.66.1-noble@sha256:6e51ecafc37cbc4a35e851b5610767561f89e7f0de7d2e91032b74a24f854199
