# TIYIN ID • OAuth Server v2.186.0

Актуальный порядок выпуска и правила Google, Telegram и OTP — в [инструкции подключения](TIYIN_ID_EMAIL.md). Этот документ сохраняет технические детали предыдущих этапов.

Статус — закрытый пилот. Дополнение к [плану TIYIN ID](TIYIN_ID_ROLLOUT.md). Версия Auth установлена по диагностике владельца. Панель Coolify, значения работающего контейнера и алгоритм его подписи не проверялись. Отсутствие флага в Compose при стандартных настройках означает отключённый OAuth Server. Уточнить эффективную конфигурацию без экспорта секретов.

## Основания выбора

Проверены [конфигурация](https://github.com/supabase/auth/blob/v2.186.0/internal/conf/configuration.go#L74-L82), [OpenAPI](https://github.com/supabase/auth/blob/v2.186.0/openapi.yaml), [маршруты](https://github.com/supabase/auth/blob/v2.186.0/internal/api/api.go#L381-L397), [согласие](https://github.com/supabase/auth/blob/v2.186.0/internal/api/oauthserver/authorize.go), [токены](https://github.com/supabase/auth/blob/v2.186.0/internal/tokens/service.go#L740) и [отзыв](https://github.com/supabase/auth/blob/v2.186.0/internal/api/oauthserver/handlers.go#L567) тега v2.186.0. Docker digest supabase/gotrue:v2.186.0 в тесте — sha256:f2112b9289422f205df4ea15b8b550d425ae42528ea54521faa32cc7b62490de.

Локально discovery объявляет HS256, но ветка GenerateIDToken отвергает HS256. С openid получили HTTP 500 при обмене кода. Выбрали штатный OAuth Authorization Code, scope email, PKCE S256 и проверку access token через GET /user. ID token не выпускается. Это не OIDC. Не менять ключ подписи, JWT issuer, aud и версию ради пилота. Для OIDC отдельно согласовать асимметричную подпись и проверку всех потребителей JWT. Scope email не ограничивает данные PostgREST. У OAuth-клиента права текущего пользователя через RLS. Допускать исключительно доверенные клиенты TIYIN, без динамической регистрации.

Кнопка SSO доступна на /auth только после включения флага. Кабинет и витрины делят один origin и клиент. App использует другой. Используется отдельная сессия на каждом origin. Код возвращается только на зарегистрированный /auth/sso. State, verifier и проверенный локальный путь хранятся в sessionStorage инициатора до 10 минут. При другом UUID в открытой сессии вход останавливается. Центр требует входа при отсутствии сессии, запрашивает согласие для первого доступа, повторное согласие определяет сервер. Supabase JS 2.120.0 вызывает стандартный /token для refresh, GoTrue отклоняет такой запрос для OAuth. Адаптер отправляет refresh соответствующей сессии на /oauth/token с client_id и заново читает /user. Перепроверить при смене SDK, ключа storage или формата сессии. Обычные способы входа продолжают работать локально. В Mini App сохраняется прежний вход. Один UUID гарантируется для одной центральной учётной записи. Независимые регистрации у провайдеров требуют проверки привязок.

## Проверка JWT без передачи токена

Владелец может открыть на своём устройстве уже авторизованный сайт TIYIN, проверить домен и выполнить в DevTools Console приведённое ниже локальное выражение после чтения. Применимо к текущему стандартному хранилищу supabase-js. Оно не делает запросов, не выводит ключи хранилища, JWT, payload или идентификаторы. Нужен только результат HS256, ES256 или RS256. При отсутствии однозначного результата не передавать содержимое хранилища. Сверить алгоритм активного ключа в защищённой конфигурации Auth. Старые сессии после ротации могут отличаться. Поле alg описывает токен, само по себе не проверяет подпись.

```js
(() => {
  try {
    const keys = Object.keys(localStorage).filter(k => /^sb-.+-auth-token$/.test(k))
    if (keys.length !== 1) return "Не определён"
    const token = JSON.parse(localStorage.getItem(keys[0]))?.access_token
    const part = token.split(".")[0].replaceAll("-", "+").replaceAll("_", "/")
    const alg = JSON.parse(atob(part)).alg
    return ["HS256", "ES256", "RS256"].includes(alg) ? alg : "Не определён"
  } catch { return "Не определён" }
})()
```

Не отправлять токен на сайты декодирования. Не включать openid и не менять ключи по результату этой пробы. При отличии алгоритма от HS256 повторить испытания на тестовых ключах соответствующего типа.

## Порядок настройки после согласования

1. Зафиксировать исходный SHA, резервную копию и проверку восстановления. Использовать GoTrue v2.186.0, Storage v1.44.2, Realtime v2.76.5, PostgREST v14.6, Kong 3.9.1 и PostgreSQL 15.8. Версии в лаборатории сверены. До переключения сопоставить конфигурацию прокси, JWT, публикации и фактические политики с изолированной копией без рабочих ключей. Уточнить внешний URL Supabase из NEXT_PUBLIC_SUPABASE_URL, далее S без завершающего слеша. Ожидается штатный путь S/auth/v1. Сохранить текущие Site URL, allowlist, маршруты, образы и сборку. Сверить состояние резервного восстановления. Не включать автодеплой.
2. Владелец уже получил четыре true. При изменении схемы повторить [identity_oauth_check.sql](../supabase/identity_oauth_check.sql) в SQL Editor. Нужны четыре true. Это чтение метаданных. При расхождении остановиться, не создавать объекты auth вручную. Дополнительной DDL-миграции для SSO нет. Для бота отдельно проверить [identity_before.sql](../supabase/identity_before.sql). Только после согласования при всех true и отсутствии ранее применённой миграции выполнить [identity_challenges.sql](../supabase/identity_challenges.sql), затем [identity_after.sql](../supabase/identity_after.sql). Ожидаются три роли и все true. Не публиковать схему tiyin_identity. При ошибке закрыть выдачу кодов, после согласования использовать [identity_disable.sql](../supabase/identity_disable.sql). Тестовый fixture.sql в рабочей базе запрещён.
3. Cloudflare → DNS. Создать id как CNAME к подтверждённому ingress Coolify или A к тому же проверенному адресу, что используется для app. Не добавлять AAAA без работающего IPv6. Установить сертификат для id.tiyin.kz, TLS Full (strict), HTTPS. В Coolify назначить https://id.tiyin.kz выделенному маршруту этой сборки на том же внутреннем порту приложения. Пропускать /, /auth/*, необходимые /api/auth/*, юридические страницы и статические ресурсы. Закрыть публикацию произвольного контента на id. Исключить кэш и запись query, Authorization, OTP и тел на всех auth-маршрутах. Не включать общие cookies поддоменов.
4. В Coolify у сервиса Auth добавить в environment Compose следующие значения. Для стенда заменить домен на разрешённый тестовый аналог и адаптировать жёсткий список origin только в тестовой сборке либо использовать изолированную маршрутизацию браузера.

```yaml
GOTRUE_OAUTH_SERVER_ENABLED: "true"
GOTRUE_OAUTH_SERVER_ALLOW_DYNAMIC_REGISTRATION: "false"
GOTRUE_OAUTH_SERVER_AUTHORIZATION_PATH: "/auth/consent"
GOTRUE_OAUTH_SERVER_AUTHORIZATION_TTL: "10m"
GOTRUE_OAUTH_SERVER_DEFAULT_SCOPE: "email"
GOTRUE_SITE_URL: "https://id.tiyin.kz"
```

Первые пять переменных относятся к серверу OAuth. Последняя глобальна. v2.186.0 склеивает SiteURL с относительным AuthorizationPath. Сначала проверить все письма, ссылки без redirectTo, восстановление, подтверждение, Google и возврат прежних клиентов. При несовместимости оставить SiteURL прежним и остановить переключение. Сохранить старые разрешённые адреса GOTRUE_URI_ALLOW_LIST, добавить точные https://id.tiyin.kz/auth/callback, https://tiyin.kz/auth/callback и https://app.tiyin.kz/auth/callback. Не использовать wildcard. Не менять API_EXTERNAL_URL, GOTRUE_JWT_ISSUER и ключи вслепую. Проверить фактический issuer и discovery через gateway. Пересоздание контейнера Auth выполняется владельцем после проверки отсутствия неожиданных встроенных миграций.

5. В Kong проверить GET /auth/v1/oauth/authorize через адресную строку без apikey. Если общий маршрут требует apikey, создать более приоритетное исключение только для GET этого точного пути с передачей upstream /oauth/authorize. Не открывать весь /oauth или /admin. Проверить отсутствие кэша и CORS для точных origin. POST /oauth/token через префикс /auth/v1 требует публичный apikey, запросы к /oauth/authorizations/* и /user также требуют bearer пользователя. Сохранить Origin и Authorization без подмены. Проверить разрешённые заголовки apikey, authorization, content-type, x-client-info и x-supabase-api-version. Проверить GET /auth/v1/health и /.well-known/openid-configuration под префиксом Auth. Не подключать неизвестный issuer.
6. Через доверенный административный клиент из закрытой сети отправить два POST к S/auth/v1/admin/oauth/clients с серверными admin Bearer и apikey по действующим правилам шлюза. Перед созданием проверить GET на том же пути, не создавать дубликаты. Тела запросов ниже.

```json
{"client_name":"TIYIN App","client_type":"public","token_endpoint_auth_method":"none","redirect_uris":["https://app.tiyin.kz/auth/sso"],"grant_types":["authorization_code","refresh_token"]}
```
```json
{"client_name":"TIYIN Web","client_type":"public","token_endpoint_auth_method":"none","redirect_uris":["https://tiyin.kz/auth/sso"],"grant_types":["authorization_code","refresh_token"]}
```

7. Во всех трёх сборках Coolify задать одинаковые public build variables NEXT_PUBLIC_TIYIN_APP_CLIENT_ID и NEXT_PUBLIC_TIYIN_WEB_CLIENT_ID из соответствующих client_id. Они должны быть разными UUID. NEXT_PUBLIC_TIYIN_SSO=1 только на стенде. Без флага функция скрыта. Сохранить URL и anon key Supabase. Никогда не встраивать service_role или секрет клиента в браузер. Node 24, npm ci --include=dev, npm run build, npm start. Флаги NEXT_PUBLIC требуют пересборки.
8. Google Cloud → APIs & Services → Credentials → существующий OAuth Web client. Сохранить прежние redirect URI. Проверить точное совпадение GOTRUE_EXTERNAL_GOOGLE_REDIRECT_URI и зарегистрированного callback Supabase, обычно S/auth/v1/callback. Прямой /auth/sso не является callback Google. Подтвердить tiyin.kz в настройках бренда. Проверить политику связывания email из актуальной инструкции TIYIN_ID_EMAIL.md до разрешения Google. SMTP, Confirm Email и Secure Email Change сохраняются.
9. Telegram → BotFather. Проверить домен Widget и Mini App, не перезаписывать домен старого Widget и webhook уведомлений. Если новый домен не разрешён, оставить вход по коду через согласованного бота. Серверные TELEGRAM_AUTH_BOT_TOKEN, TIYIN_ID_OTP_SECRET и TIYIN_ID_WEBHOOK_SECRET хранить только в runtime. Два последних независимы, не менее 32 случайных байт каждый, одинаковы на репликах. Для webhook использовать base64url. NEXT_PUBLIC_TELEGRAM_BOT_USERNAME должен соответствовать тому же боту. Ограничить частоту выдачи и проверки на ingress. Сверить getWebhookInfo без записи токена. Только для выделенного бота настроить HTTPS /api/auth/telegram-bot и secret_token из предыдущего плана. Проверить повтор initData, возврат в том же WebView и системный браузер. Не передавать сессию из WebView в Safari.
10. До выпуска проверить матрицу ниже и получить отдельное согласование. При откате остановить новые входы, отозвать выданные тестовые согласия через DELETE /auth/v1/user/oauth/grants?client_id=<uuid> с bearer владельца согласия. Проверить отказ refresh. Локальный logout отдельного сервиса не завершает центральную сессию. Действующий JWT может приниматься до exp. Для массового отзыва нужен отдельный согласованный план. Восстановить прежнюю сборку с выключенным флагом, исходные SiteURL, allowlist и конфигурацию gateway и Auth. После отката возможен повторный обычный вход. Не удалять пользователей, записи auth или историю.

## Условия допуска и безопасный откат

- Проверить, что текущий Kong не переписывает пользовательский Authorization на apikey, а хост Realtime соответствует tenant. Включать маршрут навигации только на точный GET, без публичного исключения для /oauth/token, /user и /admin. Не переносить тестовый kong.yml целиком. Сохранить действующие маршруты PostgREST, файлов, WebSocket, банковских уведомлений и ограничения CORS.
- Проверить актуальную политику паролей и срок JWT, согласовать допустимое окно после отзыва. Не обещать мгновенное отключение по logout. В аварийном случае заблокировать затронутые операции на доверенном шлюзе и отключить соответствующие подключения Realtime. Не открывать их до истечения access token с учётом допуска времени и проверки отказа. Уже выданные ссылки Storage требуют отдельного учёта их TTL. Не ротировать общий ключ ради одного пользователя.
- Google разрешён после проверки провайдера по [новой инструкции](TIYIN_ID_EMAIL.md). Явная ручная привязка остаётся для другого адреса.
- При недоступном техническом адресе остановить самостоятельную замену. Сохранить вход Telegram, не удалять аккаунт и не создавать новый. Для исключения требуется отдельно согласованная процедура из [плана восстановления](TIYIN_ID_ROLLOUT.md). Не выдавать доступ по одному совпавшему адресу, не отключать Secure Email Change. Проверить GOTRUE_MAILER_AUTOCONFIRM=false и GOTRUE_MAILER_SECURE_EMAIL_CHANGE_ENABLED=true.
- Допуск только после реальных проверок в изоляции. Сравнить вход владельца, сотрудника и покупателя в двух компаниях до и после SSO, запрет чужих операций, обновление WebSocket, доступ к закрытым файлам, восстановление пароля, открытие ссылки в другом браузере, возврат из Telegram и Google на iPhone. Проверить Safari и установленную PWA. При ошибке действовать по шагу 10. Не откатывать клиентские данные.

## Границы испытаний

- npm test и production-сборка в изоляции. tests/gotrue186.mjs использует локальный Auth на 127.0.0.1:18999 с синтетическим HS256 и автоподтверждением только на стенде. В повторном прогоне PostgREST v14.6 доступен на 127.0.0.1:18998. В отдельной PostgreSQL 15.8 тестовая таблица fixture(owner_id uuid default auth.uid(), label text) содержит чужую строку, RLS разрешает только owner_id = auth.uid(). Тестовая auth.uid() читает sub из request.jwt.claims. Проверены три клиента, отказ повторного обмена, обновление, отзыв grant и logout. Это не политики production.
- tests/sso-browser.cjs использует Chromium, playwright-core и локальную сборку на 127.0.0.1:3200 с URL https://identity.invalid, двумя зарегистрированными клиентами и SSO=1. Браузер перехватывает адреса сервисов, направляет Auth в локальный контейнер, заменяет тестовый origin центра и имитирует profiles и конечные страницы. Проверены вход с паролем, согласие, три возврата, повторный вход, обновление SDK и отклонение неверного state. Не проверены реальные DNS, Kong и кросс-доменные ограничения iOS.
- Повторная проверка 14.12.2026 от aff25c56. Ветка разработки. Auditor вернул метаданные public формата v1, PostgreSQL 150008. Владелец подтвердил четыре проверки OAuth. Ни одна из них не описывает фактические условия политик RLS.
- Запущены реальные сервисы указанных версий. Для трёх крупных образов проверены SHA-256 слоёв, файловые системы распакованы в tmpfs из-за нехватки диска в Docker VFS. Использованы их исполняемые файлы в отдельных контейнерах со стендовыми параметрами запуска. Это не копия production Compose. Подробности в [описании стенда](../tests/identity-stack/README.md).
- OAuth прошёл через Kong. Без ключа защищённый /health вернул 401, навигация /oauth/authorize работала без ключа. Тестовые роли и политики PostgREST и Storage исключили чужую строку, вставку для чужой компании, чтение и запись чужих файлов. Realtime доставил свои INSERT до и после обновления, чужих событий в проверенной последовательности не было. Один пользователь на одну тестовую компанию. Не проверены все комбинации владельцев, покупателей и сотрудников рабочей схемы.
- В дополнительном прогоне с JWT сроком 10 секунд только для тестового refresh после отзыва согласия повторный refresh отклонён, до exp PostgREST и Storage вернули 200, Realtime ещё доставил событие. После exp канал закрылся или сообщил ошибку, PostgREST вернул 401, Storage отказал с HTTP 400. Не переносить этот тестовый срок в production.
- GoTrue с локальным SMTP и Secure Email Change сохранил прежний адрес после одного подтверждения нового. Два подтверждения сохранили UUID при повторном входе с новым адресом. Доступ к обеим почтам был только на тестовом стенде. У пользователя с недоступным старым ящиком этот сценарий не завершится.
- Исходники [ручной привязки](https://github.com/supabase/auth/blob/v2.186.0/internal/api/identity.go#L121) запрещают присвоить уже занятую внешнюю identity. При обычном OAuth-входе [DetermineAccountLinking](https://github.com/supabase/auth/blob/v2.186.0/internal/models/linking.go#L112) и [external.go](https://github.com/supabase/auth/blob/v2.186.0/internal/api/external.go#L323) допускают автоматическое присоединение новой identity по подтверждённому email в общем домене связывания. Эта модель разрешена для подтверждённого адреса по условиям новой инструкции. Разные UUID не объединять.
