export async function consumerAction(
  token: string,
  body: Record<string, unknown>,
) {
  const res = await fetch("/api/consumer", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify(body),
    keepalive: true,
  });
  if (!res.ok) throw Error(String(res.status));
  return res.json();
}
