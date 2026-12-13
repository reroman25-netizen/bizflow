"use client";

import { useState } from "react";

export function OrderRecoveryControls({ orderId, accessToken }: { orderId: string; accessToken: string }) {
  const [method, setMethod] = useState("");
  const [message, setMessage] = useState("");
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);

  async function mutate(action: "issue" | "revoke") {
    setPending(true);
    setCode("");
    setMessage("");
    try {
      const response = await fetch("/api/orders/access", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ action, orderId, verification: method }),
      });
      if (!response.ok) throw Error();
      const data = await response.json();
      setCode(data.code || "");
      setMessage(action === "issue"
        ? "Код действует 15 минут. Передайте его только проверенному покупателю лично."
        : "Доступ покупателя отозван.");
    } catch {
      setMessage("Не удалось изменить доступ к заказу.");
    } finally {
      setPending(false);
    }
  }

  return <details className="ui-recovery">
    <summary>Доступ покупателя</summary>
    <p>Если личность получателя нельзя подтвердить, код не выдавайте.</p>
    <select className="ui-field" aria-label="Как проверен получатель" value={method} onChange={event => setMethod(event.target.value)}>
      <option value="">Выберите способ проверки</option>
      <option value="in_person">Проверен лично</option>
      <option value="verified_existing_channel">Подтверждён согласованный канал</option>
    </select>
    <button type="button" disabled={!method || pending} onClick={() => mutate("issue")}>Выдать код</button>
    <button type="button" disabled={pending} onClick={() => {
      if (window.confirm("Отозвать доступ покупателя к этому заказу?")) void mutate("revoke");
    }}>Отозвать доступ</button>
    {message && <p role="status">{message}</p>}
    {code && <output>{code}</output>}
  </details>;
}
