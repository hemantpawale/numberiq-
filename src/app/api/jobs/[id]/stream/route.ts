import { getSessionUser } from "@/lib/auth";
import { getJobProgress, jobEmitter, type JobProgressPayload } from "@/lib/job-runner";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return new Response("Unauthorized", { status: 401 });
  }

  const { id } = await context.params;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      const send = (payload: JobProgressPayload) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          // Stream closed
        }
      };

      const initial = getJobProgress(id);
      if (initial) {
        send(initial);
      }

      const listener = (payload: JobProgressPayload) => {
        send(payload);
        if (["COMPLETED", "CANCELLED", "FAILED"].includes(payload.status)) {
          cleanup();
          try {
            controller.close();
          } catch {
            // Already closed
          }
        }
      };

      const keepAlive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": keep-alive\n\n"));
        } catch {
          cleanup();
        }
      }, 15000);

      const cleanup = () => {
        clearInterval(keepAlive);
        jobEmitter.off(`job:${id}`, listener);
      };

      jobEmitter.on(`job:${id}`, listener);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
