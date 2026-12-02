import assert from "node:assert/strict";
import { test } from "node:test";

import { workersReleaseBom } from "./workers-sbom.ts";

// Fork-only. A project whose Worker is built with OpenNext: OpenNext is a
// development dependency, and so is the AWS SDK it depends on.
const development = [{ name: "cdx:npm:package:development", value: "true" }];

const component = (
  name: string,
  version: string,
  properties: typeof development = [],
) => ({ "bom-ref": `${name}@${version}`, name, properties, version });

const lockfile = {
  packages: {
    "": { name: "signudoc", version: "0.9.5" },
    "node_modules/zod": { version: "4.6.7" },
    "node_modules/eslint": { dev: true, version: "9.39.5" },
    "node_modules/@opennextjs/cloudflare": { dev: true, version: "1.20.19" },
    "node_modules/@opennextjs/aws": { dev: true, version: "4.2.1" },
    "node_modules/@aws-sdk/client-s3": { dev: true, version: "3.984.0" },
  },
};

const fullBom = {
  components: [
    component("zod", "4.6.7"),
    component("eslint", "9.39.5", development),
    component("@opennextjs/cloudflare", "1.20.19", development),
    component("@opennextjs/aws", "4.2.1", development),
    component("@aws-sdk/client-s3", "3.984.0", development),
  ],
  dependencies: [
    {
      dependsOn: [
        "zod@4.6.7",
        "eslint@9.39.5",
        "@opennextjs/cloudflare@1.20.19",
      ],
      ref: "signudoc@0.9.5",
    },
    {
      dependsOn: ["@opennextjs/aws@4.2.1", "@aws-sdk/client-s3@3.984.0"],
      ref: "@opennextjs/cloudflare@1.20.19",
    },
    {
      dependsOn: ["@aws-sdk/client-s3@3.984.0"],
      ref: "@opennextjs/aws@4.2.1",
    },
  ],
  metadata: {
    // npm names the project after the folder it ran in.
    component: {
      ...component("checkout-folder", "0.9.5"),
      "bom-ref": "signudoc@0.9.5",
      purl: "pkg:npm/signudoc@0.9.5",
    },
  },
};

test("a Workers release's SBOM lists the app's production packages and the OpenNext runtime", () => {
  const bom = workersReleaseBom(fullBom, lockfile, "0.9.5-workers.1");

  assert.deepEqual(
    bom.components.map((entry) => entry["bom-ref"]),
    ["zod@4.6.7", "@opennextjs/cloudflare@1.20.19", "@opennextjs/aws@4.2.1"],
  );
  // It ships in the Worker, so it is not marked as development.
  assert.deepEqual(
    bom.components.map((entry) => entry.properties),
    [[], [], []],
  );
});

test("a Workers release's SBOM is versioned as the release, and named as the package wherever it is made", () => {
  const bom = workersReleaseBom(fullBom, lockfile, "0.9.5-workers.1");

  assert.equal(bom.metadata.component.version, "0.9.5-workers.1");
  assert.equal(bom.metadata.component["bom-ref"], "signudoc@0.9.5-workers.1");
  assert.equal(bom.metadata.component.purl, "pkg:npm/signudoc@0.9.5-workers.1");
  assert.equal(bom.metadata.component.name, "signudoc");
});

test("the OpenNext runtime keeps its place in the dependency graph, without its AWS SDK", () => {
  const bom = workersReleaseBom(fullBom, lockfile, "0.9.5-workers.1");

  assert.deepEqual(bom.dependencies, [
    {
      dependsOn: ["zod@4.6.7", "@opennextjs/cloudflare@1.20.19"],
      ref: "signudoc@0.9.5-workers.1",
    },
    {
      dependsOn: ["@opennextjs/aws@4.2.1"],
      ref: "@opennextjs/cloudflare@1.20.19",
    },
    { dependsOn: [], ref: "@opennextjs/aws@4.2.1" },
  ]);
});

test("without the OpenNext runtime installed, there is no SBOM", () => {
  const withoutRuntime = {
    ...fullBom,
    components: fullBom.components.filter(
      (entry) => !entry.name.startsWith("@opennextjs/"),
    ),
  };

  assert.throws(
    () => workersReleaseBom(withoutRuntime, lockfile, "0.9.5-workers.1"),
    /@opennextjs\/cloudflare, @opennextjs\/aws/,
  );
});
