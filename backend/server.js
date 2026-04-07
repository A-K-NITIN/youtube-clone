import { createServer } from 'node:http'
import { Database } from './lib/db.js'
import {
  badRequest,
  createId,
  ensureMp4,
  forbidden,
  json,
  methodNotAllowed,
  notFound,
  nowIso,
  parseVisibility,
  pickVideoSummary,
  readJsonBody,
  unauthorized,
  verifyPassword,
  hashPassword,
} from './lib/utils.js'

const PORT = Number(process.env.PORT || 4000)
const db = new Database()

function getUrl(req) {
  return new URL(req.url, `http://${req.headers.host}`)
}

function getBearerToken(req) {
  const header = req.headers.authorization

  if (!header?.startsWith('Bearer ')) {
    return null
  }

  return header.slice('Bearer '.length)
}

function findSessionUser(req) {
  const token = getBearerToken(req)

  if (!token) {
    return null
  }

  const session = db.state.sessions.find((entry) => entry.token === token)

  if (!session) {
    return null
  }

  return db.state.users.find((user) => user.id === session.userId) ?? null
}

function requireAuth(req, res) {
  const user = findSessionUser(req)

  if (!user) {
    unauthorized(res)
    return null
  }

  return user
}

function getChannelByUserId(userId) {
  return db.state.channels.find((channel) => channel.ownerUserId === userId) ?? null
}

function serializeUser(user) {
  const channel = getChannelByUserId(user.id)

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    pictureUrl: user.pictureUrl,
    createdAt: user.createdAt,
    channel: channel
      ? {
          id: channel.id,
          name: channel.name,
          pictureUrl: channel.pictureUrl,
          subscriberCount: channel.subscriberCount,
        }
      : null,
  }
}

function serializeComment(comment) {
  const author = db.state.users.find((user) => user.id === comment.authorUserId)
  return {
    id: comment.id,
    content: comment.content,
    createdAt: comment.createdAt,
    videoId: comment.videoId,
    author: author
      ? {
          id: author.id,
          name: author.name,
          pictureUrl: author.pictureUrl,
          channelId: author.channelId,
        }
      : null,
  }
}

function serializeChannel(channel) {
  const owner = db.state.users.find((user) => user.id === channel.ownerUserId)
  const videos = db.state.videos
    .filter((video) => video.channelId === channel.id && video.visibility === 'public')
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .map((video) => pickVideoSummary(video, channel))

  return {
    id: channel.id,
    name: channel.name,
    pictureUrl: channel.pictureUrl,
    subscriberCount: channel.subscriberCount,
    owner: owner ? serializeUser(owner) : null,
    videos,
  }
}

function getVideoForViewer(videoId, viewerId = null) {
  const video = db.state.videos.find((entry) => entry.id === videoId)

  if (!video) {
    return null
  }

  const canSeePrivate = viewerId && viewerId === video.ownerUserId
  if (video.visibility === 'private' && !canSeePrivate) {
    return 'forbidden'
  }

  const channel = db.state.channels.find((entry) => entry.id === video.channelId)
  const reaction = viewerId
    ? db.state.reactions.find(
        (entry) => entry.userId === viewerId && entry.videoId === video.id,
      )?.value ?? null
    : null

  return {
    ...pickVideoSummary(video, channel),
    filename: video.filename,
    mimeType: video.mimeType,
    ownerUserId: video.ownerUserId,
    viewerReaction: reaction,
    commentsCount: db.state.comments.filter((comment) => comment.videoId === video.id).length,
  }
}

function listVideosForViewer(viewerId = null, predicate = () => true) {
  return db.state.videos
    .filter((video) => video.visibility === 'public' || video.ownerUserId === viewerId)
    .filter(predicate)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .map((video) =>
      pickVideoSummary(
        video,
        db.state.channels.find((channel) => channel.id === video.channelId),
      ),
    )
}

async function handleSignup(req, res) {
  const body = await readJsonBody(req)
  const email = body.email?.trim().toLowerCase()
  const password = body.password?.trim()
  const name = body.name?.trim()
  const pictureUrl = body.pictureUrl?.trim() || ''

  if (!email || !password || !name) {
    return badRequest(res, 'name, email, and password are required')
  }

  if (password.length < 6) {
    return badRequest(res, 'password must be at least 6 characters')
  }

  if (db.state.users.some((user) => user.email === email)) {
    return badRequest(res, 'an account with this email already exists')
  }

  const createdAt = nowIso()
  const userId = createId('user')
  const channelId = createId('channel')
  const token = createId('token')

  await db.update((state) => {
    state.users.push({
      id: userId,
      email,
      passwordHash: hashPassword(password),
      name,
      pictureUrl,
      channelId,
      createdAt,
    })

    state.channels.push({
      id: channelId,
      ownerUserId: userId,
      name,
      pictureUrl,
      subscriberCount: 0,
      createdAt,
    })

    state.sessions.push({
      id: createId('session'),
      token,
      userId,
      createdAt,
    })
  })

  const user = db.state.users.find((entry) => entry.id === userId)
  return json(res, 201, { token, user: serializeUser(user) })
}

async function handleLogin(req, res) {
  const body = await readJsonBody(req)
  const email = body.email?.trim().toLowerCase()
  const password = body.password?.trim()

  if (!email || !password) {
    return badRequest(res, 'email and password are required')
  }

  const user = db.state.users.find((entry) => entry.email === email)

  if (!user || !verifyPassword(password, user.passwordHash)) {
    return unauthorized(res, 'invalid email or password')
  }

  const token = createId('token')

  await db.update((state) => {
    state.sessions.push({
      id: createId('session'),
      token,
      userId: user.id,
      createdAt: nowIso(),
    })
  })

  return json(res, 200, { token, user: serializeUser(user) })
}

async function handleCurrentUserUpdate(req, res, user) {
  const body = await readJsonBody(req)
  const name = body.name?.trim()
  const pictureUrl = body.pictureUrl?.trim()

  await db.update((state) => {
    const storedUser = state.users.find((entry) => entry.id === user.id)
    const channel = state.channels.find((entry) => entry.ownerUserId === user.id)

    if (name) {
      storedUser.name = name
      if (channel) {
        channel.name = name
      }
    }

    if (pictureUrl !== undefined) {
      storedUser.pictureUrl = pictureUrl
      if (channel) {
        channel.pictureUrl = pictureUrl
      }
    }
  })

  const updated = db.state.users.find((entry) => entry.id === user.id)
  return json(res, 200, { user: serializeUser(updated) })
}

async function handleVideoCreate(req, res, user) {
  const body = await readJsonBody(req)
  const filename = body.filename?.trim()
  const mimeType = body.mimeType?.trim() || ''
  const videoUrl = body.videoUrl?.trim()
  const thumbnailUrl = body.thumbnailUrl?.trim() || ''
  const title = body.title?.trim()
  const description = body.description?.trim() || ''

  if (!filename || !videoUrl || !title) {
    return badRequest(res, 'filename, videoUrl, and title are required')
  }

  if (!ensureMp4(filename, mimeType)) {
    return badRequest(res, 'only MP4 uploads are supported right now')
  }

  const createdAt = nowIso()
  const channel = getChannelByUserId(user.id)
  const videoId = createId('video')

  await db.update((state) => {
    state.videos.push({
      id: videoId,
      ownerUserId: user.id,
      channelId: channel.id,
      filename,
      mimeType: mimeType || 'video/mp4',
      videoUrl,
      thumbnailUrl,
      title,
      description,
      visibility: parseVisibility(body.visibility),
      viewCount: 0,
      likeCount: 0,
      dislikeCount: 0,
      createdAt,
      updatedAt: createdAt,
    })
  })

  return json(res, 201, { video: getVideoForViewer(videoId, user.id) })
}

async function handleVideoUpdate(req, res, user, videoId) {
  const existing = db.state.videos.find((video) => video.id === videoId)

  if (!existing) {
    return notFound(res, 'video not found')
  }

  if (existing.ownerUserId !== user.id) {
    return forbidden(res, 'you can only edit your own videos')
  }

  const body = await readJsonBody(req)

  await db.update((state) => {
    const video = state.videos.find((entry) => entry.id === videoId)

    if (body.title?.trim()) {
      video.title = body.title.trim()
    }

    if (body.description !== undefined) {
      video.description = body.description.trim()
    }

    if (body.thumbnailUrl !== undefined) {
      video.thumbnailUrl = body.thumbnailUrl.trim()
    }

    if (body.visibility !== undefined) {
      video.visibility = parseVisibility(body.visibility)
    }

    video.updatedAt = nowIso()
  })

  return json(res, 200, { video: getVideoForViewer(videoId, user.id) })
}

async function handleVideoDelete(res, user, videoId) {
  const existing = db.state.videos.find((video) => video.id === videoId)

  if (!existing) {
    return notFound(res, 'video not found')
  }

  if (existing.ownerUserId !== user.id) {
    return forbidden(res, 'you can only delete your own videos')
  }

  await db.update((state) => {
    state.videos = state.videos.filter((video) => video.id !== videoId)
    state.comments = state.comments.filter((comment) => comment.videoId !== videoId)
    state.reactions = state.reactions.filter((reaction) => reaction.videoId !== videoId)
  })

  return json(res, 200, { success: true })
}

async function handleViewIncrement(res, videoId) {
  const existing = db.state.videos.find((video) => video.id === videoId)

  if (!existing) {
    return notFound(res, 'video not found')
  }

  await db.update((state) => {
    const video = state.videos.find((entry) => entry.id === videoId)
    video.viewCount += 1
  })

  return json(res, 200, { views: db.state.videos.find((video) => video.id === videoId).viewCount })
}

async function handleReaction(req, res, user, videoId) {
  const body = await readJsonBody(req)
  const value = body.value

  if (!['like', 'dislike', 'none'].includes(value)) {
    return badRequest(res, "value must be 'like', 'dislike', or 'none'")
  }

  const existingVideo = db.state.videos.find((video) => video.id === videoId)

  if (!existingVideo) {
    return notFound(res, 'video not found')
  }

  await db.update((state) => {
    const video = state.videos.find((entry) => entry.id === videoId)
    const existingReaction = state.reactions.find(
      (entry) => entry.userId === user.id && entry.videoId === videoId,
    )

    if (existingReaction?.value === 'like') {
      video.likeCount -= 1
    }

    if (existingReaction?.value === 'dislike') {
      video.dislikeCount -= 1
    }

    if (!existingReaction && value !== 'none') {
      state.reactions.push({
        id: createId('reaction'),
        userId: user.id,
        videoId,
        value,
        createdAt: nowIso(),
      })
    } else if (existingReaction && value === 'none') {
      state.reactions = state.reactions.filter((entry) => entry.id !== existingReaction.id)
    } else if (existingReaction) {
      existingReaction.value = value
    }

    if (value === 'like') {
      video.likeCount += 1
    }

    if (value === 'dislike') {
      video.dislikeCount += 1
    }
  })

  return json(res, 200, { video: getVideoForViewer(videoId, user.id) })
}

async function handleCommentCreate(req, res, user, videoId) {
  const video = db.state.videos.find((entry) => entry.id === videoId)

  if (!video) {
    return notFound(res, 'video not found')
  }

  const body = await readJsonBody(req)
  const content = body.content?.trim()

  if (!content) {
    return badRequest(res, 'comment content is required')
  }

  const comment = {
    id: createId('comment'),
    videoId,
    authorUserId: user.id,
    content,
    createdAt: nowIso(),
  }

  await db.update((state) => {
    state.comments.push(comment)
  })

  return json(res, 201, { comment: serializeComment(comment) })
}

async function handleCommentDelete(res, user, commentId) {
  const comment = db.state.comments.find((entry) => entry.id === commentId)

  if (!comment) {
    return notFound(res, 'comment not found')
  }

  if (comment.authorUserId !== user.id) {
    return forbidden(res, 'you can only delete your own comments')
  }

  await db.update((state) => {
    state.comments = state.comments.filter((entry) => entry.id !== commentId)
  })

  return json(res, 200, { success: true })
}

async function handleSubscribe(res, user, channelId, shouldSubscribe) {
  const channel = db.state.channels.find((entry) => entry.id === channelId)

  if (!channel) {
    return notFound(res, 'channel not found')
  }

  if (channel.ownerUserId === user.id) {
    return badRequest(res, 'you cannot subscribe to your own channel')
  }

  await db.update((state) => {
    const existing = state.subscriptions.find(
      (entry) => entry.subscriberUserId === user.id && entry.channelId === channelId,
    )

    if (shouldSubscribe && !existing) {
      state.subscriptions.push({
        id: createId('sub'),
        subscriberUserId: user.id,
        channelId,
        createdAt: nowIso(),
      })
      channel.subscriberCount += 1
    }

    if (!shouldSubscribe && existing) {
      state.subscriptions = state.subscriptions.filter((entry) => entry.id !== existing.id)
      channel.subscriberCount -= 1
    }
  })

  return json(res, 200, {
    channel: serializeChannel(db.state.channels.find((entry) => entry.id === channelId)),
  })
}

async function routeRequest(req, res) {
  const url = getUrl(req)
  const { pathname, searchParams } = url
  const viewer = findSessionUser(req)

  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS')

  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    res.end()
    return
  }

  try {
    if (pathname === '/api/health' && req.method === 'GET') {
      return json(res, 200, { ok: true })
    }

    if (pathname === '/api/auth/signup') {
      if (req.method !== 'POST') {
        return methodNotAllowed(res)
      }

      return handleSignup(req, res)
    }

    if (pathname === '/api/auth/login') {
      if (req.method !== 'POST') {
        return methodNotAllowed(res)
      }

      return handleLogin(req, res)
    }

    if (pathname === '/api/me') {
      const user = requireAuth(req, res)
      if (!user) return

      if (req.method === 'GET') {
        return json(res, 200, { user: serializeUser(user) })
      }

      if (req.method === 'PATCH') {
        return handleCurrentUserUpdate(req, res, user)
      }

      return methodNotAllowed(res)
    }

    if (pathname === '/api/videos' && req.method === 'GET') {
      const ownerFilter = searchParams.get('owner')
      return json(res, 200, {
        videos: listVideosForViewer(viewer?.id, (video) => {
          if (!ownerFilter) {
            return true
          }

          return video.ownerUserId === ownerFilter || video.channelId === ownerFilter
        }),
      })
    }

    if (pathname === '/api/videos' && req.method === 'POST') {
      const user = requireAuth(req, res)
      if (!user) return
      return handleVideoCreate(req, res, user)
    }

    if (pathname === '/api/search' && req.method === 'GET') {
      const query = searchParams.get('q')?.trim().toLowerCase() || ''

      return json(res, 200, {
        query,
        results: listVideosForViewer(viewer?.id, (video) =>
          query ? video.title.toLowerCase().includes(query) : true,
        ),
      })
    }

    if (pathname === '/api/feed' && req.method === 'GET') {
      const user = requireAuth(req, res)
      if (!user) return

      const subscribedChannelIds = new Set(
        db.state.subscriptions
          .filter((entry) => entry.subscriberUserId === user.id)
          .map((entry) => entry.channelId),
      )

      return json(res, 200, {
        videos: listVideosForViewer(user.id, (video) => subscribedChannelIds.has(video.channelId)),
      })
    }

    const channelMatch = pathname.match(/^\/api\/channels\/([^/]+)$/)
    if (channelMatch) {
      const channelId = channelMatch[1]
      const channel = db.state.channels.find((entry) => entry.id === channelId)

      if (!channel) {
        return notFound(res, 'channel not found')
      }

      if (req.method === 'GET') {
        return json(res, 200, { channel: serializeChannel(channel) })
      }

      if (req.method === 'POST' || req.method === 'DELETE') {
        const user = requireAuth(req, res)
        if (!user) return
        return handleSubscribe(res, user, channelId, req.method === 'POST')
      }

      return methodNotAllowed(res)
    }

    const videoViewMatch = pathname.match(/^\/api\/videos\/([^/]+)\/view$/)
    if (videoViewMatch) {
      if (req.method !== 'POST') {
        return methodNotAllowed(res)
      }

      return handleViewIncrement(res, videoViewMatch[1])
    }

    const videoReactionMatch = pathname.match(/^\/api\/videos\/([^/]+)\/reaction$/)
    if (videoReactionMatch) {
      if (req.method !== 'POST') {
        return methodNotAllowed(res)
      }

      const user = requireAuth(req, res)
      if (!user) return
      return handleReaction(req, res, user, videoReactionMatch[1])
    }

    const videoCommentsMatch = pathname.match(/^\/api\/videos\/([^/]+)\/comments$/)
    if (videoCommentsMatch) {
      const videoId = videoCommentsMatch[1]
      const video = getVideoForViewer(videoId, viewer?.id)

      if (!video) {
        return notFound(res, 'video not found')
      }

      if (video === 'forbidden') {
        return forbidden(res, 'this video is private')
      }

      if (req.method === 'GET') {
        const comments = db.state.comments
          .filter((comment) => comment.videoId === videoId)
          .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
          .map(serializeComment)

        return json(res, 200, { comments })
      }

      if (req.method === 'POST') {
        const user = requireAuth(req, res)
        if (!user) return
        return handleCommentCreate(req, res, user, videoId)
      }

      return methodNotAllowed(res)
    }

    const singleVideoMatch = pathname.match(/^\/api\/videos\/([^/]+)$/)
    if (singleVideoMatch) {
      const videoId = singleVideoMatch[1]

      if (req.method === 'GET') {
        const video = getVideoForViewer(videoId, viewer?.id)

        if (!video) {
          return notFound(res, 'video not found')
        }

        if (video === 'forbidden') {
          return forbidden(res, 'this video is private')
        }

        return json(res, 200, { video })
      }

      if (req.method === 'PATCH') {
        const user = requireAuth(req, res)
        if (!user) return
        return handleVideoUpdate(req, res, user, videoId)
      }

      if (req.method === 'DELETE') {
        const user = requireAuth(req, res)
        if (!user) return
        return handleVideoDelete(res, user, videoId)
      }

      return methodNotAllowed(res)
    }

    const commentMatch = pathname.match(/^\/api\/comments\/([^/]+)$/)
    if (commentMatch) {
      if (req.method !== 'DELETE') {
        return methodNotAllowed(res)
      }

      const user = requireAuth(req, res)
      if (!user) return
      return handleCommentDelete(res, user, commentMatch[1])
    }

    return notFound(res)
  } catch (error) {
    return badRequest(res, error.message)
  }
}

async function start() {
  await db.init()

  const server = createServer(routeRequest)

  server.listen(PORT, () => {
    console.log(`Backend server running on http://localhost:${PORT}`)
  })
}

start()
