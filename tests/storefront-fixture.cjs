const art = (i) =>
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><rect width="300" height="300" fill="#${["eddacc", "dfdfd4", "ccdeea", "efdfbb"][i % 4]}"/><rect x="67" y="39" width="176" height="236" fill="#0001"/><rect x="62" y="32" width="176" height="236" fill="#fff9eb" stroke="#302c24" stroke-width="5"/><clipPath id="a"><rect x="75" y="45" width="150" height="210"/></clipPath><g clip-path="url(#a)"><circle cx="${130 + i * 10}" cy="126" r="64" fill="#${["ee5428", "175447", "284c9e", "ffad10"][i % 4]}"/><path d="M75 255V${120 + i * 19} Q190 255 225 140V255Z" fill="#242326"/></g></svg>`,
  );
let products = ["Вечер в Алматы", "Ботаника", "Синяя волна", "Охра"].map(
  (name, i) => ({
    id: "p" + i,
    name,
    description:
      "Авторская печать на плотной матовой бумаге. Формат 30 × 40 см.",
    category: ["Постеры", "Графика", "Абстракция", "Миниатюры"][i],
    price: 5900 + i * 1000,
    image_url: art(i),
    gallery_urls: [art((i + 1) % 4)],
    old_price: i ? null : 7500,
  }),
);
require("http")
  .createServer((r, s) => {
    s.setHeader("Access-Control-Allow-Origin", "*");
    s.setHeader("Access-Control-Allow-Headers", "*");
    s.setHeader("Content-Type", "application/json");
    s.end(
      JSON.stringify(
        r.url.includes("/businesses")
          ? [
              {
                id: "demo",
                slug: "atelier",
                name: "Atelier",
                brand_color: "#215ad9",
                city: "Алматы",
              },
            ]
          : r.url.includes("/products")
            ? products
            : [],
      ),
    );
  })
  .listen(4312, "127.0.0.1");
