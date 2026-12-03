/**
 * GET /api/cron/blog-generate — autonomous blog publishing (Vercel Cron).
 *
 * Each run tops up the topic backlog from the live catalog, then writes one
 * article. The schedule is Tuesday and Friday (15:00 UTC): two posts a week.
 * A third weekly post of the same template does not earn more US search
 * visits, and a burst of near-duplicate guides is the pattern Google treats
 * as scaled content. With BLOG_AUTOPUBLISH=true they go live immediately;
 * otherwise they're filed as drafts for review in /admin/blog. The blog index
 * and any new post paths are revalidated so published posts appear without a
 * deploy.
 *
 * Fluid CPU reserve does not stop this cron, and it does not skip the
 * thumbnail. Every post gets an AI hero grounded in the products the
 * article links to. Other image crons still yield while CPU is reserved.
 *
 * `maxDuration` is raised so a run can comfortably finish its batch (article
 * generation is a single chat call, but we leave headroom).
 * Auth: Vercel attaches `Authorization: Bearer ${CRON_SECRET}`.
 */
import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { isDbConfigured } from "@/lib/db";
import { isBlogGenConfigured } from "@/lib/blog/generate";
import { runBlogGeneration, BLOG_CRON_BATCH } from "@/lib/blog/engine";

export const runtime = "nodejs";
// Article writing is one chat call, but the Cursor image model hero generation polls
// the KIE gateway for up to ~2-3 min — give the run generous headroom.
export const maxDuration = 300; // seconds (Vercel Pro allows up to 300)

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return req.headers.get("authorization") === `Bearer ${secret}`;
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: true, generated: 0, reason: "no-db" });
  }
  if (!isBlogGenConfigured()) {
    return NextResponse.json({
      ok: true,
      generated: 0,
      reason: "no-openai-key",
    });
  }

  const res = await runBlogGeneration({ max: BLOG_CRON_BATCH });

  // Surface newly published posts immediately.
  if (res.published > 0) {
    revalidatePath("/blog");
    for (const slug of res.slugs) revalidatePath(`/blog/${slug}`);
  }

  return NextResponse.json({ ok: true, ...res });
}
