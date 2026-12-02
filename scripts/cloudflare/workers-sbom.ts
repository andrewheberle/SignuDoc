// Fork-only. Do not include it in any upstream pull request.
//
// Writes a Workers release's SBOM to standard output (src/lib/workers-sbom.ts
// says what it lists). Run it after `npm ci`, in the checkout of the
// deployment tag. .github/workflows/workers-release.yml runs it.
//
// Usage: node scripts/cloudflare/workers-sbom.ts <version> > signudoc-<version>.cdx.json
//   where <version> is the Workers release, such as 0.9.5-workers.1.

import { execFileSync } from "node:child_process";
import fs from "node:fs";

import { type Lockfile } from "../../src/lib/sbom.ts";
import { workersReleaseBom } from "../../src/lib/workers-sbom.ts";

const version = process.argv[2];

if (!version || !/^\d+\.\d+\.\d+-workers\.\d+$/.test(version)) {
  console.error(
    "Usage: node scripts/cloudflare/workers-sbom.ts <version>, such as 0.9.5-workers.1",
  );
  process.exit(1);
}

const fullBom = JSON.parse(
  execFileSync(
    "npm",
    ["sbom", "--sbom-format=cyclonedx", "--sbom-type=application"],
    // The full SBOM of a project this size runs to a few megabytes.
    { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
  ),
) as Parameters<typeof workersReleaseBom>[0];
const lockfile = JSON.parse(
  fs.readFileSync("package-lock.json", "utf8"),
) as Lockfile;

process.stdout.write(
  `${JSON.stringify(workersReleaseBom(fullBom, lockfile, version), null, 2)}\n`,
);
