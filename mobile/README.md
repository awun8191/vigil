# Vigil Mobile

Flutter companion app for [Vigil](../README.md): pairs with the backend over a
one-time code, streams agent runs over SSE, renders the atmospheric Home
briefing and Today panel, manages For You / For Vigil tasks, and gates every
external side-effect behind an approval card.

## Design system

Colors, radii, typography, and surfaces follow the canonical spec in
[`../design.md`](../design.md). Tokens are ported one-to-one into
`lib/core/theme/kite_tokens.dart` (`KiteDark` / `KiteLight` mirror the CSS
theme blocks): **port any token change in both themes in the same change**.

`core/theme/kite_theme.dart` exposes the active palette (`context.kite`) and
editorial type roles (`context.kiteType`), so widgets never branch on
`isDark`. Surfaces use the documented patterns — the atmospheric canvas
(`shared/widgets/atmosphere_background.dart`: sky gradient, drifting clouds,
grain), `KiteCard` (`.hark-card`), `GlassPill` (`.chrome-pill`), the floating
glass bottom navigation, asymmetric chat bubbles, approval surfaces with
full-round pills, and the `.composer-black` `InputPill`. Motion is spring-eased
and honours reduced-motion (`MediaQuery.disableAnimations`).

## Architecture

Modular clean architecture with three layers. Dependencies point inward only:
`presentation → bloc → repository (interface) → data (impl) → core`.

```
lib/
├── main.dart                        # Bootstrap: DI, BlocObserver, runApp
├── app.dart                         # MaterialApp.router, global BlocProviders, theme mode
│
├── core/                            # App-wide infrastructure (zero feature knowledge)
│   ├── config/env.dart              # --dart-define: VIGIL_API_BASE, mock mode, feature flags
│   ├── constants/app_constants.dart # Timeouts, SSE backoff, storage keys, header names
│   ├── di/injection.dart            # Root get_it container calling each module's di.dart
│   ├── errors/app_exception.dart    # Mirrors backend {code, message, request_id, details}
│   ├── errors/failure.dart          # Sealed Failure classes + failureFromObject mapping
│   ├── logging/app_logger.dart      # Structured logger + AppBlocObserver for transitions
│   ├── network/api_client.dart      # Dio, Bearer auth, Idempotency-Key interceptor, envelope parsing
│   ├── network/sse_client.dart      # Reusable SSE parser + reconnect with Last-Event-ID replay
│   ├── network/token_store.dart     # TokenStore abstraction (secure storage / in-memory)
│   ├── router/app_router.dart       # go_router: /splash, /pair, Home, Chat, Tasks, Settings
│   └── theme/
│       ├── kite_tokens.dart         # Design tokens ported from web/src/styles/tokens.css
│       ├── kite_theme.dart          # KitePalette + KiteType accessors (context.kite)
│       ├── app_theme.dart           # Inter + Newsreader TextTheme, transparent scaffold
│       └── theme_cubit.dart         # Persisted ThemeMode
│
├── shared/                          # Reusable UI across 2+ modules
│   ├── a2ui/
│   │   ├── a2ui_renderer.dart       # A2UI v0.9 recursive renderer (structure/state split)
│   │   └── json_pointer.dart        # RFC 6901 resolver for data_model bindings
│   └── widgets/                     # AtmosphereBackground, KiteCard/GlassPill, controls,
│                                    # indicators, FloatingNav, MarkdownContent, ThinkingCapsule
│
└── modules/                         # Mirrors backend/src/modules/
    ├── auth/                        # Pairing codes (VIG-XXXXXX), vgt_ token in secure storage
    ├── cards/                       # Proactive Home cards (Today panel, briefing, sheet)
    ├── tasks/                       # For You / For Vigil tasks, run-now, recommendations
    ├── voice/                       # Groq Whisper recording (scaffold)
    ├── widgets/                     # A2UI dashboard rail (scaffold)
    ├── settings/                    # Grouped shell; Appearance live, sections push as pages
    └── chat/                        # Full module layout:
        ├── di.dart                  # ChatRepository → ChatRepositoryImpl, ChatBloc factory
        ├── repository/chat_repository.dart       # Abstract contract (bloc + tests depend on this)
        ├── data/
        │   ├── models/              # MessageDto, RunDto, RunEvent, ContextUsageDto, ApprovalRequestDto
        │   ├── sources/chat_remote_source.dart   # Dio + SSE to /chat, /runs, /approvals
        │   └── repositories/chat_repository_impl.dart  # Maps AppException → Failure
        ├── bloc/                    # chat_bloc / chat_event / chat_state
        └── presentation/chat_page/  # Page folder → page file → widgets/ inside it
            ├── chat_page.dart
            └── widgets/             # input_pill, approval_card, ask_user_card,
                                     # chat_message_list, chat_empty_state, context_usage_bar
```

### Presentation convention

Each screen is a **folder named after the page**, containing the page component
and a nested `widgets/` folder for its private parts:

```
presentation/<page_name>/
├── <page_name>.dart      # The page component (stateful if it owns controllers)
└── widgets/              # Widgets used only by this page
```

Widgets shared by 2+ modules live in `lib/shared/widgets/` instead.

### State machines

BLoC/Cubit only; no business logic in widgets.

- **AuthBloc** — `unknown → unpaired | paired`; the router redirects on state
  and holds `/splash` until bootstrap verification settles.
- **ChatBloc** — `idle → runStarting → streaming ⇄ awaitingApproval → idle`,
  with `ChatError` for load/stream failures. SSE frames become
  `StreamEventReceived`; a run's terminal frame reloads persisted history so
  the optimistic bubble is replaced by the canonical message.
- **CardsBloc** — `loading → loaded`, stale-on-refresh-failure, optimistic
  dismiss.
- **TasksBloc** — loads `/tasks` + pending recommendations; optimistic
  complete, run-now, delete, and recommendation accept/dismiss, revalidating
  after each mutation.
- **TodayBloc** — groups `/tasks` into the Home Today buckets (For You /
  For Vigil / Blockers).

### Wire contract notes (backend = source of truth)

- Base URL: `/api/v1` (see `backend/src/config/router.py`).
- Auth: `Authorization: Bearer vgt_...` on every call; the token is emitted
  once by `POST /auth/pair` and stored in Android Keystore / iOS Keychain.
- Every mutating request carries `Idempotency-Key`; scopes are keyed per
  logical action (`send-message:<local-id>`) and released on success —
  mirrors `web/src/lib/idempotency.ts`.
- Errors: `{code, message, request_id, details}` → `AppException` → sealed
  `Failure` (never show raw server text).
- SSE: `GET /runs/{id}/events` with `Last-Event-ID` replay on reconnect;
  frames are `id: <step>\nevent: <type>\ndata: <json>\n\n`.

## Getting started

```sh
# Resolve packages
flutter pub get

# Run against a backend (emulator loopback default is baked in)
flutter run --dart-define=VIGIL_API_BASE=http://10.0.2.2:8000/api/v1

# Physical device / LAN backend
flutter run --dart-define=VIGIL_API_BASE=http://192.168.1.10:8000/api/v1

# HTTPS deployment
flutter run --dart-define=VIGIL_API_BASE=https://vigil.example.com/api/v1
```

`VIGIL_API_BASE` supports both HTTPS and plain HTTP (the Android manifest
permits cleartext for self-hosted LAN backends; TLS is always allowed).

## Verification

```sh
flutter analyze          # lints + type checks
flutter test             # unit + widget tests incl. design smoke (54)
```

CI runs both on every push/PR (see `.github/workflows/ci.yml`).

## Deployment

### Android

```sh
# Debug APK
flutter build apk --debug

# Release APK / App Bundle (defaults to debug signing until a keystore exists)
flutter build apk --release --dart-define=VIGIL_API_BASE=https://your-host/api/v1
flutter build appbundle --release --dart-define=VIGIL_API_BASE=https://your-host/api/v1
```

Release signing: create `android/keystore.properties` (git-ignored) with:

```properties
storeFile=/path/to/upload-keystore.jks
storePassword=...
keyAlias=upload
keyPassword=...
```

Gradle picks it up automatically; without it, release builds fall back to the
debug key so `flutter run --release` still works locally.

- `applicationId` / namespace: `com.vigil.mobile`
- `minSdk`: 23 (flutter_secure_storage / Android Keystore)
- R8 shrinking enabled for release; rules in `android/app/proguard-rules.pro`

### Environment variables (all `--dart-define`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `VIGIL_API_BASE` | `http://10.0.2.2:8000/api/v1` | Backend base URL (HTTPS or HTTP) |
| `VIGIL_MOCK_MODE` | `false` | Serve fixtures instead of network |
| `VIGIL_FEATURE_VOICE` | `true` | Voice input feature flag |
| `VIGIL_FEATURE_WIDGETS` | `true` | Dashboard rail feature flag |
| `VIGIL_FLAVOR` | `dev` | Build flavor label for diagnostics |

### iOS

iOS scaffolding is not generated yet (`flutter create --platforms=ios .`);
the Dart code is platform-agnostic and the token store uses Keychain once the
platform folder exists.

## Milestones

| Milestone | Scope |
| --- | --- |
| M1 (this) | Architecture, pairing, chat + SSE + approvals, atmospheric Home + Today panel, Tasks workspace, theming |
| M2 | Settings section bodies (memory, connectors, usage, skills, security), A2UI rail |
| M3 | Voice input, artifact viewer, push notifications, iOS |
