import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Express } from "express";
import swaggerUi from "swagger-ui-express";
import { parse } from "yaml";

let cachedSpec: Record<string, unknown> | null = null;

function loadSpec(): Record<string, unknown> {
  if (cachedSpec) {
    return cachedSpec;
  }
  const path = join(process.cwd(), "openapi", "openapi.yaml");
  const raw = readFileSync(path, "utf8");
  cachedSpec = parse(raw) as Record<string, unknown>;
  return cachedSpec;
}

export function mountSwagger(app: Express): void {
  const spec = loadSpec();

  app.get("/openapi.json", (_req, res) => {
    res.json(spec);
  });

  app.use(
    "/api-docs",
    swaggerUi.serve,
    swaggerUi.setup(spec, {
      customSiteTitle: "Freight & Shipping API",
      swaggerOptions: {
        persistAuthorization: true,
        docExpansion: "list",
        filter: true,
        tryItOutEnabled: true,
      },
    })
  );
}
