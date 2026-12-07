# Single source of truth for the E2E container image. It lives in the
# web-e2e project so that changing it makes "nx affected" rerun e2e.
# Never built: the CI job reads this FROM line and runs the e2e job inside
# that image.
# Dependabot (docker ecosystem) bumps tag and digest here. The tag must
# match the exact @playwright/test version in package-lock.json, which
# .github/scripts/check-playwright-image.mjs enforces in CI.
FROM mcr.microsoft.com/playwright:v1.65.2-noble@sha256:d25b33f3d4d72b7cdc149823ebe8ced8df5d9cd2ceb543cfc92e1bfac071d2e5
