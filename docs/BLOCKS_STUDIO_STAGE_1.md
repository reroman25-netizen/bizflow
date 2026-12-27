# TIYIN Blocks Studio 1.0 · этап 1

Маршрут `/design-system/blocks-studio` встроен в существующий Next.js. Он отвечает 404 без `TIYIN_BLOCKS_STUDIO_PREVIEW=1`. При включённом флаге разрешён localhost либо точный хост закрытого предпросмотра из `TIYIN_BLOCKS_STUDIO_PREVIEW_HOST`. Настройка для публичного сайта не предусмотрена.

## Компоненты и границы

- `app/design-system/blocks-studio/page.tsx` — вход и ограничение доступа.
- `Studio.tsx` — оболочка, история экранов, редактирование и локальное сохранение. Каждый бизнес имеет собственную композицию блоков. Оформление хранит ссылки на канонические записи демонстрационного каталога.
- `Editors.tsx` — библиотека, редактор блока и настройки витрины. Библиотека и экран покупателя используют общий `BlockView`.
- `blocks.tsx` — общие карточки, детали и рендерер всех типов блоков. Навигация и диалоги используют существующие `components/ui/Navigation.tsx` и `components/ui/Sheet.tsx`.
- `model.ts`, `demo.ts`, `style.css` — контракты, утверждённые значения, три демонстрационных каталога и изолированные стили. Product Block по умолчанию без собственного фона, карточки белые. Размеры, раскладки, пропорции, акцент и настройки блоков работают на демо-данных.
- `public/blocks-studio/` — локальные WebP и три беззвучных MP4 по 5 секунд. Фото кафе взяты из визуальной библиотеки TIYIN, одежда и салон используют сгенерированные изображения. Крупные планы подготовлены из этих же материалов.
- `tests/blocks-studio-browser.cjs` — браузерный сценарий этапа 1.

## Существующие точки интеграции

Текущая публичная витрина использует `app/[slug]/`, `app/company/[slug]/` и `app/apps/[key]/`. Действующий renderer находится в `components/pwa/Renderer.tsx`, корзина и детали в `components/pwa/Cart.tsx` и `components/pwa/PurchaseDetails.tsx`. Редактор использует `app/dashboard/AppsWorkspace.tsx`, а Каталог 2.0 — `app/dashboard/CatalogV2.tsx` и `lib/catalogVariants.ts`. Границы авторизации определены в `lib/identityDestination.ts` и `docs/BUSINESS_ISOLATION.md`. Просмотрены только точки сопряжения. Проверки production-политик RLS и подключение этих модулей относятся к следующему этапу.

## Проверка

```sh
npm run typecheck
npm run check:ui -- origin/main
npm test
NEXT_PUBLIC_SUPABASE_URL=https://identity.invalid NEXT_PUBLIC_SUPABASE_ANON_KEY=fixture npm run build
TIYIN_BLOCKS_STUDIO_PREVIEW=1 npm run start -- --hostname 127.0.0.1 --port 3005
node tests/blocks-studio-browser.cjs
```

Для браузерного сценария нужен Chromium. При заданном `TIYIN_BLOCKS_OUTPUT` сохраняются скриншоты. Видеозапись запускается через `TIYIN_RECORD_VIDEO=1` при наличии FFmpeg в конфигурации Playwright. Отдельного ESLint-скрипта в проекте нет. Форматирование новых файлов проверено Prettier.

Корзина, цены и доступность вариантов на этом этапе проверяются по локальным демонстрационным данным. Кнопки заказа и записи сообщают, что эти операции в демо недоступны. Настоящие контакты, отзывы и бизнес-данные отсутствуют. Сохранение локальное для браузера. Мобильные проверки выполнены в Chromium с эмуляцией сенсорного ввода. Safari и реальные устройства, авторизация, серверная проверка цен, RLS, оплата и перенос действующего редактора остаются за пределами этапа 1.
