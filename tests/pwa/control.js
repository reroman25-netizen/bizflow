document.addEventListener("click", async (e) => {
  const action = e.target.dataset.op;
  if (!action) return;
  const id = e.target.closest("article").id;
  e.target.disabled = true;
  try {
    const r = await fetch("/pwa51/manage", {
      method: "POST",
      headers: { "content-type": "application/json", "x-tiyin-csrf": "1" },
      body: JSON.stringify({ action, id }),
    });
    if (!r.ok) throw Error();
    location.reload();
  } catch {
    e.target.disabled = false;
    alert("Проверьте текущее состояние заказа");
  }
});
