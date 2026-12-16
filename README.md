# BORA Messenger

BORA Messenger is a real-time messaging web application (Messenger/Telegram-inspired) with original branding, built with a React + TypeScript frontend and a Node.js + Express + Socket.IO backend backed by MySQL.

## Features

- **Auth**: Register, login, logout, forgot/reset password, JWT auth, bcrypt password hashing
- **Profile**: Display name, username, email, phone, avatar upload, bio/status
- **Friends**: Search users by username/email/phone, send/accept/reject friend requests, remove friends
- **Real-time chat**: One-to-one and group chats via Socket.IO
- **Messaging**: Text, emoji, image/file attachments, timestamps, edit/delete, reply, message search
- **Presence**: Online/offline indicators, typing indicators, read receipts, unread counts
- **Controls**: Block/unblock users, mute conversations, delete conversations
- **UI**: 3-column desktop layout, responsive mobile layout, light/dark mode, original BORA branding
- **Security**: Helmet, rate limiting on auth, input validation (Zod), auth checks on conversation access, file type/size limits

## Tech Stack

- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, Socket.IO Client, Axios, Lucide icons
- **Backend**: Node.js, Express, TypeScript, Socket.IO, MySQL (`mysql2`), JWT, bcrypt, Multer, Zod
- **Database**: MySQL 8
- **Realtime**: WebSocket (Socket.IO)

## Project Structure

```text
.
├── README.md
├── docker-compose.yml
├── .gitignore
├── backend/
│   ├── .env.example
│   ├── Dockerfile
│   ├── package.json
│   ├── tsconfig.json
│   ├── migrations/
│   │   └── 001_init.sql          # Full MySQL schema (tables, FKs, indexes)
│   ├── uploads/                  # Uploaded avatars/files (runtime)
│   └── src/
│       ├── index.ts              # Express app + Socket.IO bootstrap
│       ├── migrate.ts            # Migration runner
│       ├── seedAdmin.ts          # Admin seeding script
│       ├── config/
│       │   ├── env.ts
│       │   └── db.ts
│       ├── middleware/
│       │   ├── auth.ts           # JWT auth guard
│       │   └── error.ts
│       ├── routes/
│       │   ├── auth.ts           # register/login/logout/me/forgot/reset
│       │   ├── users.ts          # profile/search/avatar
│       │   ├── friends.ts        # friend requests/friends
│       │   ├── conversations.ts  # chats/messages/read/mute/search
│       │   └── misc.ts           # blocks/notifications/presence
│       ├── services/
│       │   └── conversations.ts
│       ├── socket/
│       │   └── index.ts          # realtime presence/typing/events
│       ├── types/
│       │   └── express.d.ts
│       └── utils/
│           ├── auth.ts
│           └── asyncHandler.ts
└── frontend/
    ├── .env.example
    ├── Dockerfile
    ├── nginx.conf                # Production reverse proxy (API + WS + SPA)
    ├── package.json
    ├── vite.config.ts
    ├── tailwind.config.js
    └── src/
        ├── main.tsx
        ├── App.tsx
        ├── index.css
        ├── types.ts
        ├── lib/
        │   ├── api.ts
        │   └── socket.ts
        ├── context/
        │   ├── AuthContext.tsx
        │   └── ThemeContext.tsx
        ├── components/
        │   └── Logo.tsx
        └── pages/
            ├── LoginPage.tsx
            ├── RegisterPage.tsx
            ├── ForgotPasswordPage.tsx
            ├── ResetPasswordPage.tsx
            └── ChatPage.tsx      # Main 3-column chat UI
```

## Database Configuration

The schema is defined in `backend/migrations/001_init.sql`.

### Tables

- `users` - accounts (email/phone/username/password hash/admin/last seen)
- `user_profiles` - display name, avatar, bio, status
- `password_resets` - hashed reset tokens with expiry
- `friend_requests` - pending/accepted/rejected requests
- `friendships` - accepted friend pairs
- `conversations` - direct/group conversations
- `conversation_members` - membership, role, mute, last_read_at
- `messages` - text/image/file/system messages, reply/edit/delete
- `message_attachments` - uploaded file metadata
- `message_reads` - per-user read receipts
- `notifications` - user notifications
- `blocked_users` - block relationships

All relations use foreign keys, with indexes on lookup columns and timestamps.

### Local DB setup

1. Create a MySQL database (or let migration create it):
   ```sql
   CREATE DATABASE bora_messenger CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   ```
2. Configure `backend/.env` (see below).
3. Run migrations:
   ```bash
   cd backend
   npm run migrate
   ```

## Local Development Setup

### Prerequisites
- Node.js 20+
- MySQL 8+

### 1) Backend

```bash
cd backend
cp .env.example .env
# edit .env with your MySQL credentials and JWT secret
npm install
npm run migrate
npm run seed:admin   # optional but recommended
npm run dev
```

Backend runs on `http://localhost:4000`.

### 2) Frontend

```bash
cd frontend
cp .env.example .env   # optional for local dev (Vite proxy is configured)
npm install
npm run dev
```

Frontend runs on `http://localhost:5173`.

## Admin Account Setup

After configuring `backend/.env` and running migrations, create an admin:

```bash
cd backend
npm run seed:admin
```

Default admin credentials (override via env vars before running):

- **Email:** `admin@bora.local`
- **Username:** `admin`
- **Password:** `Admin@12345`

To set custom admin credentials:

```bash
ADMIN_EMAIL=you@example.com \
ADMIN_USERNAME=admin \
ADMIN_PHONE=+85512345678 \
ADMIN_PASSWORD='StrongPassword123!' \
ADMIN_NAME='BORA Admin' \
npm run seed:admin
```

> Change the admin password immediately after first login in a real deployment.

## Environment Variables

### Backend (`backend/.env`)

| Variable | Description | Example |
|---|---|---|
| `PORT` | API port | `4000` |
| `NODE_ENV` | `development` / `production` | `production` |
| `CLIENT_ORIGIN` | Allowed frontend origin (CORS) | `https://your-domain.com` |
| `DB_HOST` | MySQL host | `db` |
| `DB_PORT` | MySQL port | `3306` |
| `DB_USER` | MySQL user | `root` |
| `DB_PASSWORD` | MySQL password | `strong-password` |
| `DB_NAME` | MySQL database | `bora_messenger` |
| `JWT_SECRET` | Long random secret | `use-a-long-random-value` |
| `JWT_EXPIRES_IN` | Token TTL | `7d` |
| `APP_URL` | Frontend URL (reset links) | `https://your-domain.com` |
| `API_URL` | Backend public URL | `https://your-domain.com` |

### Frontend (`frontend/.env`)

| Variable | Description | Example |
|---|---|---|
| `VITE_API_URL` | Backend base URL (empty in dev when using proxy) | `https://api.your-domain.com` |

## Deployment (KOOMPI Cloud)

This project is deployment-ready with Docker. The recommended approach on KOOMPI Cloud is Docker Compose (or equivalent container deployment).

### Option A: Docker Compose (recommended)

1. Copy the project to your KOOMPI Cloud server.
2. Create a production env file (or export env vars). At minimum set:
   - `DB_PASSWORD` (strong password)
   - `JWT_SECRET` (long random secret)
   - `CLIENT_ORIGIN` (your public app URL, e.g. `https://bora.example.com`)
   - `APP_URL` / `API_URL` (public URLs)
3. Build and start:
   ```bash
   docker compose up -d --build
   ```
4. Run migrations (first deploy):
   ```bash
   docker compose exec backend node dist/migrate.js
   ```
5. Seed admin:
   ```bash
   docker compose exec backend node dist/seedAdmin.js
   ```
6. Point your KOOMPI Cloud domain to the frontend service (port 80). The included Nginx config proxies:
   - `/api/*` -> backend
   - `/socket.io/*` -> backend (WebSocket upgrade enabled)
   - `/uploads/*` -> backend
7. Enable HTTPS at the KOOMPI Cloud ingress/load balancer (or add TLS termination). Set `CLIENT_ORIGIN`, `APP_URL`, and `API_URL` to `https://...`.

### Option B: Manual (Node + Nginx)

- Build backend: `npm install && npm run build && npm run migrate && node dist/index.js`
- Build frontend: `npm install && npm run build` and serve `dist/` with Nginx
- Use the provided `frontend/nginx.conf` as the reverse-proxy template (keeps API + Socket.IO on same origin)
- Run backend with a process manager (PM2/systemd)

### Production checklist

- [ ] Set a strong `JWT_SECRET`
- [ ] Set `NODE_ENV=production`
- [ ] Set `CLIENT_ORIGIN` to the exact frontend origin
- [ ] Enable HTTPS
- [ ] Run DB migrations
- [ ] Change default admin password
- [ ] Configure persistent storage for `uploads/` and MySQL volume
- [ ] Confirm WebSocket proxying (`/socket.io/` upgrade headers)

## Smoke Test (local, verified)

The following flow was executed locally against a MySQL 8 container with the real backend:

- Migration: ✅ `npm run migrate` completed
- Admin seed: ✅ `npm run seed:admin` created admin
- Health check: ✅ `GET /api/health`
- Register: ✅ two users registered (Alice, Bob)
- Login/JWT: ✅ token issued
- User search: ✅ search by username
- Friend request: ✅ sent
- Friend accept: ✅ accepted and direct conversation created
- Messaging: ✅ two messages stored and fetched
- Unread count: ✅ conversation list shows unread
- Read receipts: ✅ mark-read endpoint
- Forgot password: ✅ reset link generated (dev link returned in non-production)

## Live Deployed Application URL

**Live URL:** _Not deployed from this environment (no KOOMPI Cloud credentials/access were available in this workspace)._ 

To produce the live URL, deploy using the Docker Compose steps above on KOOMPI Cloud and map your domain to the frontend service. Once deployed, the app will be available at your configured domain (e.g. `https://bora.your-koompi-domain.com`).

## Notes / Known Limitations

- Password reset emails are logged to the backend console when SMTP is not configured; in non-production the API also returns a `devResetLink` for testing. Configure SMTP for production email delivery.
- Read receipts are tracked per message (`message_reads`) and conversation `last_read_at`; the UI shows delivery/check indicators and updates on read events.
- For production file storage at scale, use object storage (S3-compatible) instead of local `uploads/`.

## License

Proprietary / project deliverable (adjust as needed).
