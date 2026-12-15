// Stale PWA versions must never start another challenge.
export async function POST() {
  return Response.json(
    { error: "Используйте почту или Google." },
    {
      status: 410,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
