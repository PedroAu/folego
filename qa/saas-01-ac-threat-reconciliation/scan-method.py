"""Bounded read-only T16 scan; reports paths/counts/hashes, never secret values."""
from pathlib import Path
import base64
import datetime
import hashlib
import json
import re

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent

RULES = {
    "aws_access_key": re.compile(r"(?<![A-Z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Z0-9])"),
    "openai_key": re.compile(r"(?<![A-Za-z0-9_-])sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}"),
    "github_token": re.compile(r"(?<![A-Za-z0-9_])(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{50,})"),
    "stripe_live_secret": re.compile(r"(?<![A-Za-z0-9_])sk_live_[A-Za-z0-9]{20,}"),
    "supabase_secret": re.compile(r"(?<![A-Za-z0-9_])sb_secret_[A-Za-z0-9_-]{20,}"),
    "private_key_material": re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----\s*[A-Za-z0-9+/=\s]{64,}-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"),
    "named_secret_literal": re.compile(r'''(?i)(?:["']?)(?:PLUGGY_CLIENT_SECRET|OPENAI_API_KEY|ANTHROPIC_API_KEY|CLOUDFLARE_API_TOKEN|SUPABASE_SERVICE_ROLE_KEY|DATABASE_URL|api[_-]?key|api[_-]?token|client[_-]?secret|service[_-]?role[_-]?key)(?:["']?)\s*[:=]\s*["']([^"'\r\n]{12,})["']'''),
    "credential_url": re.compile(r'''(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|https?)://[^\s:/"'<>]{1,120}:[^\s@/"'<>]{8,120}@'''),
}
JWT = re.compile(r"eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{10,}")
PLACEHOLDER = re.compile(r"(?i)^(?:your[-_ ]|example|placeholder|fixture|synthetic|test[-_]|dummy|fake|configure|changeme|replace|<|\$\{|process\.|env\.)")


def detect(text):
    found = {}
    for name, pattern in RULES.items():
        matches = list(pattern.finditer(text))
        if name == "named_secret_literal":
            matches = [match for match in matches if not PLACEHOLDER.search(match.group(1))]
        if matches:
            found[name] = len(matches)
    service_role_jwts = 0
    for token in JWT.findall(text):
        try:
            payload = token.split(".")[1]
            data = json.loads(base64.urlsafe_b64decode(payload + "=" * ((-len(payload)) % 4)))
            if isinstance(data, dict) and data.get("role") == "service_role":
                service_role_jwts += 1
        except Exception:
            pass
    if service_role_jwts:
        found["supabase_service_role_jwt"] = service_role_jwts
    return found


positive_fixtures = {
    "aws_access_key": "AKIA" + "A" * 16,
    "openai_key": "sk-" + "A" * 48,
    "github_token": "ghp_" + "a" * 36,
    "stripe_live_secret": "sk_live_" + "a" * 24,
    "supabase_secret": "sb_secret_" + "a" * 24,
    "private_key_material": "-----BEGIN PRIVATE KEY-----\n" + "A" * 64 + "\n-----END PRIVATE KEY-----",
    "named_secret_literal": "PLUGGY_CLIENT_SECRET=\"" + "Ab9" * 16 + "\"",
    "credential_url": "postgresql://demo:" + "Ab9" * 8 + "@localhost/db",
}
encode = lambda data: base64.urlsafe_b64encode(json.dumps(data).encode()).decode().rstrip("=")
positive_fixtures["supabase_service_role_jwt"] = encode({"alg": "HS256"}) + "." + encode({"role": "service_role"}) + "." + "A" * 32
negative_fixture = 'const secret=env.PLUGGY_CLIENT_SECRET; const OPENAI_API_KEY=process.env.OPENAI_API_KEY; PLUGGY_CLIENT_SECRET="fixture-example-value"; apiKey="configure-no-servidor";'
checks = {name: detect(value).get(name, 0) == 1 for name, value in positive_fixtures.items()}
checks["negative_runtime_placeholder"] = not detect(negative_fixture)
assert all(checks.values()), checks

sets = {
    "source": [path for suffix in ["*.json", "*.js", "*.mjs", "*.ts", "*.mts", "*.tsx", "*.jsx", "*.html", "*.css", "*.md"] for path in ROOT.glob(suffix)] + [path for directory in ["src", "server", "app", "scripts", "db", "public", "tests", "drizzle", "build", "lib", "patches"] for path in (ROOT / directory).rglob("*") if path.is_file()],
    "environmentFiles": [path for path in ROOT.glob(".env*") if path.is_file()],
    "client": [path for path in (ROOT / "dist/client").rglob("*") if path.is_file()],
    "server": [path for path in (ROOT / "dist/server").rglob("*") if path.is_file()],
    "browserArtifact": [path for path in (ROOT / ".browser-dist").rglob("*") if path.is_file()],
}
report = {
    "capturedAtUtc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    "methodSha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
    "scope": "selected current Folego package roots, local environment files and current client/server/browser build artifacts",
    "exclusions": ["node_modules", ".wrangler", "git history", "other packages", "qa evidence"],
    "matchedValuesRetained": False,
    "sets": {},
}
for group, files in sets.items():
    scanned = 0
    binary = 0
    findings = []
    inventory = []
    for path in sorted(set(files)):
        data = path.read_bytes()
        relative = str(path.relative_to(ROOT))
        inventory.append({"path": relative, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()})
        if b"\0" in data[:4096]:
            binary += 1
            continue
        try:
            text = data.decode("utf8")
        except UnicodeDecodeError:
            binary += 1
            continue
        scanned += 1
        found = detect(text)
        if found:
            findings.append({"path": relative, "rules": found})
    report["sets"][group] = {
        "textFilesScanned": scanned,
        "binarySkipped": binary,
        "bytes": sum(item["bytes"] for item in inventory),
        "findings": findings,
        "inventorySha256": hashlib.sha256(json.dumps(inventory, sort_keys=True).encode()).hexdigest(),
    }
    (OUT / f"{group}-scan-inventory.json").write_text(json.dumps(inventory, indent=2) + "\n")

(OUT / "detector-fixture-results.json").write_text(json.dumps({
    "checks": checks,
    "positiveCases": len(positive_fixtures),
    "negativeCases": 1,
    "syntheticOnly": True,
    "matchedValuesRetained": False,
}, indent=2) + "\n")
(OUT / "secret-scan.sanitized.json").write_text(json.dumps(report, indent=2) + "\n")
print(json.dumps({
    "fixtureChecks": checks,
    "sets": {name: {"textFilesScanned": data["textFilesScanned"], "binarySkipped": data["binarySkipped"], "bytes": data["bytes"], "findingFiles": len(data["findings"])} for name, data in report["sets"].items()},
}, indent=2))
