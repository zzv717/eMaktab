// 🏷 Versiya — prod'da qaysi commit ishlab turganini bilish uchun.
//
// Nega kerak: har merge'dan keyin "yangilanish chiqdimikan?" degan savol
// tug'iladi. Vercel har deploy'da VERCEL_GIT_COMMIT_SHA beradi, shu bilan
// /api/version javobi qaysi commit ekanini aniq aytadi.
//
// Misol: /api/version → { ok: true, sha: "f42b7d8…", short: "f42b7d8", env: "production" }
export const dynamic = "force-dynamic";

export async function GET() {
  const sha = (process.env.VERCEL_GIT_COMMIT_SHA ?? "").trim();
  const branch = (process.env.VERCEL_GIT_COMMIT_REF ?? "").trim();
  return Response.json({
    ok: true,
    sha: sha || null,
    short: sha ? sha.slice(0, 7) : null,
    branch: branch || null,
    env: process.env.VERCEL_ENV ?? null,
  });
}
