// Fork-only. Do not include it in any upstream pull request.
//
// The SBOM of a Workers release: every package a production install
// contains (src/lib/sbom.ts), plus the OpenNext runtime the Worker is built
// with. OpenNext is a development dependency, since it builds the Worker,
// but its own code runs inside it. The packages OpenNext depends on for
// deploying to AWS do not, so they are not listed.
//
// The SBOM is versioned as the Workers release, such as 0.9.5-workers.1.

import {
  type CycloneDxBom,
  keepProductionPackages,
  type Lockfile,
} from "./sbom.ts";

export const WORKER_RUNTIME_PACKAGES = [
  "@opennextjs/cloudflare",
  "@opennextjs/aws",
] as const;

const DEVELOPMENT_PROPERTY = "cdx:npm:package:development";

type Property = { name: string; value: string };

type Component = CycloneDxBom["components"][number] & {
  properties?: Property[];
  purl?: string;
};

type Bom = CycloneDxBom & {
  components: Component[];
  metadata: { component: Component };
};

export function workersReleaseBom<FullBom extends Bom>(
  fullBom: FullBom,
  lockfile: Lockfile,
  version: string,
): FullBom {
  const bom = keepProductionPackages(fullBom, lockfile);
  const allComponents: Component[] = fullBom.components;
  const runtime = allComponents
    .filter((component) =>
      (WORKER_RUNTIME_PACKAGES as readonly string[]).includes(component.name),
    )
    // It ships in the Worker, whatever npm calls it.
    .map((component) => ({
      ...component,
      properties: component.properties?.filter(
        (property) => property.name !== DEVELOPMENT_PROPERTY,
      ),
    }));
  const missing = WORKER_RUNTIME_PACKAGES.filter(
    (name) => !runtime.some((component) => component.name === name),
  );

  if (missing.length > 0) {
    throw new Error(
      `The Worker's runtime is not installed: ${missing.join(", ")}. Run npm ci first.`,
    );
  }

  const components = [...bom.components, ...runtime];
  const project = fullBom.metadata.component;
  // npm names the project after the folder it runs in, but its bom-ref
  // after package.json, so the name is taken from there.
  const packageName = project["bom-ref"].slice(
    0,
    project["bom-ref"].lastIndexOf("@"),
  );
  const projectRef = `${packageName}@${version}`;
  const kept = new Set([
    project["bom-ref"],
    ...components.map((component) => component["bom-ref"]),
  ]);
  // The full graph, trimmed to what is kept, so the runtime sits where npm
  // put it.
  const dependencies = (fullBom.dependencies ?? [])
    .filter((entry) => kept.has(entry.ref))
    .map((entry) => ({
      ...entry,
      dependsOn: entry.dependsOn?.filter((ref) => kept.has(ref)),
      ...(entry.ref === project["bom-ref"] ? { ref: projectRef } : {}),
    }));

  return {
    ...bom,
    components,
    dependencies,
    metadata: {
      ...bom.metadata,
      component: {
        ...project,
        "bom-ref": projectRef,
        name: packageName,
        ...(project.purl ? { purl: `pkg:npm/${projectRef}` } : {}),
        version,
      },
    },
  };
}
