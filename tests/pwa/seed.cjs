const { randomUUID } = require("node:crypto");
module.exports = async ({ a, query, admin, call }) => {
  const inventory = [],
    routes = new Map();
  const add = (file, folder = "slides") => {
    const ext = file.split(".").pop(),
      kind = ext === "mp4" ? "video" : "image";
    const key = randomUUID(),
      id = (kind === "video" ? "v" : folder[0]) + "_" + key + "_" + ext;
    const asset = {
      file,
      business: a,
      folder,
      id,
      name: key + "." + ext,
      kind,
      url: "/pwa51/files/" + a + "/" + id,
    };
    inventory.push(asset);
    return asset;
  };
  admin.storage.from = (bucket) => ({
    list: async (path) => ({
      data: inventory.filter(
        (f) =>
          path === a + "/" + f.folder &&
          (bucket === "tiyin-storefront-video") === (f.kind === "video"),
      ),
    }),
    getPublicUrl: (path) => ({
      data: {
        publicUrl: inventory.find(
          (f) => path === a + "/" + f.folder + "/" + f.name,
        )?.url,
      },
    }),
  });
  const req = async (...args) => {
    const r = await call(...args);
    if (r.status >= 300)
      throw Error(args[0] + " " + r.status + JSON.stringify(r.data));
    return r.data;
  };
  const text = (text) => ({ kind: "text", text }),
    section = (text) => ({ kind: "section", text }),
    picture = (kind, file, text) => ({
      kind,
      media: add(file + ".webp").id,
      text,
    });
  const apps = [
    [
      "coffee",
      "Tamyr Coffee",
      "forest",
      "#12634e",
      "coffee",
      "Зерно из Эфиопии и свежая выпечка каждый день.",
      [
        picture("slide", "coffee", "Утро с Tamyr"),
        picture("slide", "cake", "Десерт к кофе −20%"),
        section("Выбор бариста"),
      ],
      [
        ["Флэт уайт", 1450, "Кофе", "coffee"],
        ["Капучино", 1200, "Кофе", "coffee"],
        ["Чизкейк с вишней", 1650, "Десерты", "cake"],
      ],
    ],
    [
      "shop",
      "Qala Objects",
      "ocean",
      "#5342c7",
      "bag",
      "Дизайн для повседневной жизни. Небольшие коллекции из Алматы.",
      [
        picture("cover", "bag", "Новая коллекция"),
        text("Два предмета из коллекции — скидка 15%"),
      ],
      [
        ["Сумка Orbit", 18500, "Аксессуары", "bag"],
        ["Ваза Halo", 14900, "Дом", "vase"],
        ["Шопер Mini", 8500, "Аксессуары", "bag"],
      ],
    ],
    [
      "salon",
      "Aru Studio",
      "clay",
      "#9e405c",
      "spa",
      "Студия ухода за лицом в центре Алматы.",
      [
        picture("cover", "spa", "Время для себя"),
        section("Наши специалисты"),
        text(
          "Алия · косметолог, 8 лет практики. Дана · специалист по уходу за кожей.",
        ),
      ],
      [
        ["Уход и увлажнение", 15000, "Лицо", "spa"],
        ["Массаж лица", 9500, "Массаж", "flower"],
      ],
    ],
    [
      "info",
      "Forma Architecture",
      "clay",
      "#a74c31",
      "arch",
      "Архитектурное бюро · Алматы",
      [
        picture("cover", "arch", "Дом света"),
        section("Об архитектуре"),
        text(
          "Мы делаем дома, в которых свет меняет пространство от восхода до заката.",
        ),
        {
          kind: "image",
          text: "Эскиз южного фасада",
          media: add("arch.mp4").id,
        },
      ],
      [],
    ],
    [
      "bakery",
      "Tamyr Bakery",
      "clay",
      "#984821",
      "cake",
      "Свежая выпечка каждое утро.",
      [picture("cover", "cake", "Выпечка и десерты")],
      [
        ["Круассан", 950, "Выпечка", "cake"],
        ["Хлеб", 850, "Выпечка", "cake"],
      ],
    ],
  ];
  let shared;
  for (const [
    slug,
    name,
    theme,
    accent,
    logo,
    description,
    blocks,
    list,
  ] of apps) {
    const shop = !!list.length && slug !== "salon",
      { id } = await req("create", { name, shop });
    const profile = {
      name,
      shop,
      description,
      address: "Алматы, ул. Садовая, 12",
      hours: "Ежедневно с 09:00 до 20:00",
      phone: "+7 000 000 00 00",
      logo: add(logo + "-logo.webp", "logos").id,
    };
    await req("configure", {
      id,
      expected: 0,
      section: "profile",
      value: profile,
    });
    const selected = [];
    for (const [label, price, category, file] of list) {
      await query("reset role");
      const [product] = await query(
        "insert into public.products(business_id,name,price,category,item_type,image_url) values ($1,$2,$3,$4,$5,$6) returning id",
        [
          a,
          label,
          price,
          category,
          slug === "salon" ? "service" : "product",
          add(file + ".webp", "products").url,
        ],
      );
      const extra =
        slug === "shop" ? "bag-logo" : slug === "coffee" ? "coffee-logo" : null;
      await query(
        "update products set description=$2,duration_label=$3,old_price=$4,badges=$5,gallery_urls=$6::jsonb where id=$1",
        [
          product.id,
          {
            "Флэт уайт":
              "Двойной эспрессо и молоко с тонкой бархатистой пеной. 200 мл.",
            Капучино: "Классический кофе с молоком. 250 мл.",
            "Чизкейк с вишней":
              "Нежный сливочный сыр, песочная основа и вишнёвый соус.",
            "Сумка Orbit":
              "Мягкая сумка для города с широкими ручками. Внутри — карман для мелочей.",
            "Уход и увлажнение":
              "Бережное очищение, увлажняющая сыворотка и питательная маска.",
          }[label] || description,
          slug === "salon" ? "45 минут" : null,
          label === "Сумка Orbit" ? 21000 : null,
          !selected.length ? ["new"] : [],
          JSON.stringify(
            !selected.length && extra
              ? [add(extra + ".webp", "products").url]
              : [],
          ),
        ],
      );
      if (label === "Чизкейк с вишней") shared = product.id;
      await query("set role service_role");
      selected.push(product.id);
    }
    if (slug === "bakery") selected.push(shared);
    if (list.length) await req("arrange", { id, expected: [], selected });
    if (slug === "coffee")
      blocks.push({
        kind: "product",
        product: selected[0],
        text: "Хит недели",
      });
    const pages = [{ title: "Главная", blocks }];
    if (list.length)
      pages.push({
        title: "О нас",
        blocks: [
          picture("image", slug === "salon" ? "flower" : logo, name),
          text(description),
          text(profile.address),
          text(profile.hours),
          text(profile.phone),
        ],
      });
    const doc = {
      version: 1,
      theme,
      menu: !!list.length,
      catalog: !!list.length,
      accent,
      pages,
    };
    await req("save", { id, expected: 1, document: doc });
    await req("publish", { id, expected: 2 });
    routes.set(slug, { business: a, app: id, enabled: true });
  }
  return { inventory, routes, req };
};
