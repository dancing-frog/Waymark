import { type NextRequest } from "next/server";
import { metric } from "@vercel/functions";
import { z } from "zod";
import { and, asc, eq, ilike, or } from "drizzle-orm";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { config } from "@/lib/config";
import { auth } from "@/lib/auth-server";
import {
  pool,
  workspace,
  cron,
  reserve,
  type Command,
} from "@/lib/db/repository";
import { members, workspaces, customers } from "@/lib/db/schema";
import { membership, permitted } from "@/lib/permissions";
import { generate } from "@/lib/ai";
import {
  escapeLikePattern,
  mapApiError,
  readResource,
  resolveMutation,
  verifyBearerSecret,
} from "@/lib/api";

const MAX_BODY_BYTES = 100_000;
const CUSTOMER_PAGE_SIZE = 25;
const KNOWN_RESOURCES = new Set([
  "cron",
  "memberships",
  "workspace",
  "customers",
  "segments",
  "campaigns",
  "templates",
  "workflows",
  "experiments",
  "analytics",
  "simulation",
  "ai",
]);

const jsonError = (message: string, status = 400) =>
  Response.json({ error: message }, { status });

// Workspace snapshots can exceed the function response limit. Send an explicit
// gzip payload so hosting layers cannot strip a Content-Encoding header.
function workspaceResponse(data: unknown) {
  const bytes = gzipSync(JSON.stringify(data));
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/gzip",
      "Cache-Control": "private, no-store, no-transform",
    },
  });
}

async function handle(
  req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const startedAt = performance.now();
  const { path } = await params,
    [resource = "", key, action] = path,
    metricResource = KNOWN_RESOURCES.has(resource) ? resource : "other",
    env = config(),
    token = req.headers.get("authorization"),
    isGet = req.method === "GET",
    isDelete = req.method === "DELETE";

  let outcome = "success";

  try {
    if (env.DATA_MODE !== "postgres") {
      outcome = "forbidden";
      return jsonError("Demo data stays in the browser", 403);
    }
    if (!process.env.DATABASE_URL) {
      outcome = "unavailable";
      return jsonError("Database unavailable", 503);
    }

    const db = pool();

    if (resource === "cron") {
      if (
        key !== "process" ||
        !isGet ||
        env.SCHEDULER_MODE !== "cron" ||
        !verifyBearerSecret(token, process.env.CRON_SECRET)
      ) {
        outcome = "unauthorized";
        return jsonError("Unauthorized", 401);
      }
      const cronStart = performance.now();
      const result = await cron(db);
      metric("waymark.cron.run", 1, { outcome: "success" });
      metric("waymark.cron.duration_ms", performance.now() - cronStart);
      return Response.json(result);
    }

    if (!isGet && req.headers.get("origin") !== req.nextUrl.origin) {
      outcome = "forbidden";
      return jsonError("Same-origin request required", 403);
    }

    const provider = auth();
    if (!provider) {
      outcome = "unavailable";
      return jsonError("Neon Auth unavailable", 503);
    }
    const { data: session } = await provider.getSession();
    const user = session?.user;
    if (!user || !z.uuid().safeParse(user.id).success) {
      outcome = "unauthorized";
      return jsonError("Sign in required", 401);
    }

    const rows = await db
      .select({
        role: members.role,
        workspace: members.workspace,
        name: workspaces.name,
      })
      .from(members)
      .innerJoin(workspaces, eq(members.workspace, workspaces.id))
      .where(eq(members.user, user.id))
      .orderBy(asc(members.workspace));
    if (!rows.length) {
      outcome = "forbidden";
      return jsonError(
        "No workspace membership. Contact your administrator.",
        403,
      );
    }
    if (resource === "memberships" && isGet) return Response.json(rows);

    const member = membership(rows, req.headers.get("x-workspace")),
      workspaceId = member.workspace,
      groq = env.AI_PROVIDER === "groq" && !!process.env.GROQ_API_KEY;

    const page = z.coerce
      .number()
      .int()
      .min(0)
      .max(100000)
      .parse(req.nextUrl.searchParams.get("page") || 0);

    if (isGet && resource === "customers" && !key) {
      const q = req.nextUrl.searchParams.get("q")?.trim().slice(0, 80);
      const pattern = q ? `%${escapeLikePattern(q)}%` : null;
      const items = await db
        .select({ data: customers.data })
        .from(customers)
        .where(
          and(
            eq(customers.workspace, workspaceId),
            pattern
              ? or(
                  ilike(customers.name, pattern),
                  ilike(customers.email, pattern),
                  ilike(customers.location, pattern),
                  ilike(customers.phone, pattern),
                )
              : undefined,
          ),
        )
        .orderBy(customers.id)
        .limit(CUSTOMER_PAGE_SIZE)
        .offset(page * CUSTOMER_PAGE_SIZE);
      return Response.json(items.map((x) => x.data));
    }

    const body: Record<string, unknown> =
      isGet || isDelete ? {} : ((await req.json()) as Record<string, unknown>);
    if (JSON.stringify(body).length > MAX_BODY_BYTES) {
      outcome = "payload_too_large";
      return jsonError("Request too large", 413);
    }

    if (resource === "ai") {
      if (
        isGet ||
        isDelete ||
        !groq ||
        !permitted(member.role, "ai", false) ||
        !key ||
        !["campaign", "content", "insights"].includes(key)
      ) {
        outcome = "forbidden";
        return jsonError("Provider unavailable", 403);
      }
      const brief = z.string().min(1).max(1800).parse(body.brief),
        digest = createHash("sha256")
          .update(key + brief)
          .digest("hex");
      if (!(await reserve(db, workspaceId, user.id, digest))) {
        outcome = "rate_limited";
        metric("waymark.ai.generate", 1, {
          operation: key,
          outcome: "rate_limited",
        });
        return Response.json(
          { error: "Request repeated or rate limited" },
          { status: 429, headers: { "Retry-After": "60" } },
        );
      }
      const aiStart = performance.now();
      try {
        const generated = await generate(key, brief);
        metric("waymark.ai.generate", 1, { operation: key, outcome: "success" });
        metric("waymark.ai.duration_ms", performance.now() - aiStart, {
          operation: key,
        });
        return Response.json(generated);
      } catch (aiErr) {
        metric("waymark.ai.generate", 1, { operation: key, outcome: "error" });
        metric("waymark.ai.duration_ms", performance.now() - aiStart, {
          operation: key,
        });
        throw aiErr;
      }
    }

    let cmd: Command | undefined;
    if (!isGet) {
      const resolved = await resolveMutation(
        req.method,
        resource,
        key,
        action,
        body,
        () => workspace(db, workspaceId, user.id),
      );
      if (resolved.kind === "response") {
        if (!resolved.response.ok) outcome = "client_error";
        return resolved.response;
      }
      cmd = resolved.command;
    }

    const state = await workspace(db, workspaceId, user.id, cmd);
    if (resource === "workspace")
      return workspaceResponse({ db: state, role: member.role, groq });
    return cmd
      ? Response.json({ revision: state.revision })
      : Response.json(readResource(state, resource, key, page), {
          headers: { "Cache-Control": "private, no-store" },
        });
  } catch (e) {
    const mapped = mapApiError(e);
    outcome = mapped.status >= 500 ? "server_error" : "client_error";
    if (mapped.log) {
      console.error("[waymark-api]", {
        method: req.method,
        resource: metricResource,
        error: e instanceof Error ? e.message : String(e),
      });
    }
    return jsonError(mapped.message, mapped.status);
  } finally {
    metric("waymark.api.request", 1, {
      resource: metricResource,
      method: req.method,
      outcome,
    });
    metric("waymark.api.duration_ms", performance.now() - startedAt, {
      resource: metricResource,
    });
  }
}

export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
