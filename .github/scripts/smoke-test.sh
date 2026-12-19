#!/usr/bin/env bash
# Smoke test of the built image: the container must serve the whole site.
#
#   .github/scripts/smoke-test.sh http://127.0.0.1:8080
#
# Run it from the root of the repository, against a container started from
# the image built by the Dockerfile. The files of the repository are the
# reference: every page and every asset must come back unchanged.
set -u

BASE_URL="${1:-http://127.0.0.1:8080}"
BASE_URL="${BASE_URL%/}"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

checks=0
failures=0

fail() {
    failures=$((failures + 1))
    echo "FAIL  $*"
}

# status <path>: HTTP status of a GET, body saved in $tmp/body
status() {
    curl -sS -o "$tmp/body" -w '%{http_code}' --max-time 10 "$BASE_URL$1" 2>"$tmp/err" || echo "000"
}

# expect_file <path> <file>: 200 and the exact content of <file>
expect_file() {
    checks=$((checks + 1))
    local code
    code="$(status "$1")"
    if [ "$code" != "200" ]; then
        fail "$1: status $code, expected 200"
    elif ! cmp -s "$tmp/body" "$2"; then
        fail "$1: the content is not the one of $2"
    fi
}

# expect_status <path> <code>
expect_status() {
    checks=$((checks + 1))
    local code
    code="$(status "$1")"
    [ "$code" = "$2" ] || fail "$1: status $code, expected $2"
}

# expect_header <path> <header name> <extended regex on its value>
expect_header() {
    checks=$((checks + 1))
    local value
    value="$(curl -sS -o /dev/null -D - --max-time 10 "$BASE_URL$1" 2>/dev/null \
        | tr -d '\r' | grep -i "^$2:" | head -n 1 | cut -d: -f2- | sed 's/^ *//')"
    if ! printf '%s' "$value" | grep -Eq "$3"; then
        fail "$1: header $2 is '${value}', expected to match '$3'"
    fi
}

echo "Smoke test against $BASE_URL"

# 1. Health route
checks=$((checks + 1))
code="$(status /api/health)"
if [ "$code" != "200" ] || ! grep -q '"status":"ok"' "$tmp/body"; then
    fail "/api/health: status $code, body '$(head -c 100 "$tmp/body")'"
fi

# 2. Pages, at the address the site links to (without .html) and with it.
#    An unknown address falls back to the home page with a 200: comparing the
#    content with the file is what tells a page from that fallback.
pages=0
while IFS= read -r file; do
    pages=$((pages + 1))
    expect_file "/${file%.html}" "$file"
    expect_file "/$file" "$file"
    if ! grep -qi '</html>' "$file"; then
        fail "$file: no closing </html> tag"
    fi
done < <(git ls-files '*.html')
[ "$pages" -ge 20 ] || fail "only $pages HTML pages found in the repository"
expect_file "/" "index.html"

# 3. Every other public file (styles, scripts, images, PDF, robots, sitemap)
assets=0
while IFS= read -r file; do
    assets=$((assets + 1))
    expect_file "/$file" "$file"
done < <(git ls-files | grep -Ev '(^|/)\.|\.html$|^(Dockerfile|nginx\.conf|README\.md)$')
[ "$assets" -ge 300 ] || fail "only $assets assets found in the repository"

expect_header "/" "Content-Type" '^text/html'
expect_header "/stylesheets.css" "Content-Type" '^text/css'
expect_header "/fonction.js" "Content-Type" 'javascript'
expect_header "/images/favIcon.png" "Content-Type" '^image/png'
expect_header "/CV_Julie_Sommaro_FR.pdf" "Content-Type" '^application/pdf'

# 4. Every address of the sitemap is a page or a file of the repository
while IFS= read -r path; do
    checks=$((checks + 1))
    path="${path#/}"
    if [ -n "$path" ] && [ ! -f "$path" ] && [ ! -f "$path.html" ]; then
        fail "sitemap.xml: /$path matches no file"
    fi
done < <(grep -o '<loc>[^<]*</loc>' sitemap.xml | sed -E 's#<loc>https?://[^/]+##; s#</loc>##')

# 5. Redirects stay relative (the HTTPS proxy talks to nginx in plain HTTP)
expect_status "/EN" 302
expect_header "/EN" "Location" '^/EN/indexEn$'
expect_status "/EN/" 302
expect_header "/images" "Location" '^/images/$'

# 6. Build and repository files are not served
for path in /Dockerfile /nginx.conf /docker-compose.yaml /docker-compose.yml /README.md; do
    expect_status "$path" 404
done
for path in /.git/HEAD /.github/workflows/build-only.yml /.dockerignore /.env /.htaccess; do
    expect_status "$path" 403
done

# 7. Security headers, on a page and on static files
for path in / /mesProjets /stylesheets.css /images/favIcon.png /CV_Julie_Sommaro_FR.pdf; do
    expect_header "$path" "X-Content-Type-Options" '^nosniff$'
    expect_header "$path" "X-Frame-Options" '^SAMEORIGIN$'
    expect_header "$path" "Strict-Transport-Security" '^max-age=[0-9]+'
    expect_header "$path" "Referrer-Policy" '.'
    expect_header "$path" "Permissions-Policy" '.'
    expect_header "$path" "Server" '^nginx$'
done

if [ "$failures" -gt 0 ]; then
    echo "$failures of $checks checks failed"
    exit 1
fi
echo "OK: $checks checks ($pages pages, $assets other files)"
