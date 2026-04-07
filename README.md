# YouTube Clone

This repo now includes a `FastAPI` + `MongoDB` backend for the first four priority groups from [feature.md](/D:/code/react/Youtube_clone/feature.md):

1. User login/signup, profile editing, and channel creation
2. Video upload metadata, update/delete, watch endpoint, and like/dislike counts
3. Comments and title-based search
4. Subscriptions and personalized homepage feed

## Backend Stack

- `FastAPI`
- `PyMongo`
- `MongoDB`

## Run The Frontend

```bash
npm run dev
```

## Run The Backend

1. Start MongoDB locally on `mongodb://localhost:27017`, or set your own connection string in `backend/.env`.
2. Install backend dependencies:

```bash
pip install -r backend/requirements.txt
```

3. Start the API:

```bash
uvicorn backend.main:app --reload
```

The API runs on `http://localhost:8000` and the interactive docs are available at `http://localhost:8000/docs`.

## Environment Variables

Copy `backend/.env.example` to `backend/.env` if you want to override defaults:

```env
MONGO_URI=mongodb://localhost:27017
MONGO_DB_NAME=youtube_clone
SESSION_TTL_DAYS=7
```

## API Notes

- Auth uses `Authorization: Bearer <token>`.
- Signup/login return a session token plus the current user and channel details.
- "Upload video" is modeled as video metadata submission for now.
- Upload requests accept either snake_case or camelCase fields like `mimeType`, `videoUrl`, and `thumbnailUrl`.
- Only `.mp4` or `video/mp4` uploads are accepted.
- Search is available at `GET /api/search?q=react`.
- Feed is available at `GET /api/feed` for the logged-in user.

## Main Routes

- `POST /api/auth/signup`
- `POST /api/auth/login`
- `GET /api/me`
- `PATCH /api/me`
- `GET /api/channels/{channel_id}`
- `POST /api/channels/{channel_id}/subscribe`
- `DELETE /api/channels/{channel_id}/subscribe`
- `GET /api/videos`
- `POST /api/videos`
- `GET /api/videos/{video_id}`
- `PATCH /api/videos/{video_id}`
- `DELETE /api/videos/{video_id}`
- `POST /api/videos/{video_id}/view`
- `POST /api/videos/{video_id}/reaction`
- `GET /api/videos/{video_id}/comments`
- `POST /api/videos/{video_id}/comments`
- `DELETE /api/comments/{comment_id}`
- `GET /api/search`
- `GET /api/feed`
