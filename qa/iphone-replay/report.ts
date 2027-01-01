import { appendFile } from "node:fs/promises";
import { join } from "node:path";

export async function POST(request: Request) {
  if (request.headers.get("host")?.split(":")[0] !== "localhost" || !process.env.RUNNER_TEMP) {
    return new Response(null, { status: 404 });
  }
  const result = await request.text();
  if (result.length > 12000) return new Response(null, { status: 413 });
  await appendFile(join(process.env.RUNNER_TEMP, "iphone-qa/replay-events.json"), JSON.stringify(JSON.parse(result)) + "\n");
  return Response.json({ ok: true });
}
