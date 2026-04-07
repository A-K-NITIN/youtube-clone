import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

export function createId(prefix) {
  return `${prefix}_${randomBytes(6).toString('hex')}`
}

export function nowIso() {
  return new Date().toISOString()
}

export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${hash}`
}

export function verifyPassword(password, storedHash) {
  const [salt, originalHash] = storedHash.split(':')
  const derivedHash = scryptSync(password, salt, 64)
  const originalBuffer = Buffer.from(originalHash, 'hex')

  if (derivedHash.length !== originalBuffer.length) {
    return false
  }

  return timingSafeEqual(derivedHash, originalBuffer)
}

export function json(res, statusCode, payload) {
  const body = JSON.stringify(payload, null, 2)
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

export function notFound(res, message = 'Route not found') {
  return json(res, 404, { error: message })
}

export function badRequest(res, message) {
  return json(res, 400, { error: message })
}

export function unauthorized(res, message = 'Authentication required') {
  return json(res, 401, { error: message })
}

export function forbidden(res, message = 'You do not have access to this resource') {
  return json(res, 403, { error: message })
}

export function methodNotAllowed(res, message = 'Method not allowed') {
  return json(res, 405, { error: message })
}

export async function readJsonBody(req) {
  const chunks = []

  for await (const chunk of req) {
    chunks.push(chunk)
  }

  if (chunks.length === 0) {
    return {}
  }

  const rawBody = Buffer.concat(chunks).toString('utf8')

  try {
    return JSON.parse(rawBody)
  } catch {
    throw new Error('Request body must be valid JSON')
  }
}

export function parseVisibility(value) {
  return value === 'private' ? 'private' : 'public'
}

export function ensureMp4(filename = '', mimeType = '') {
  const normalizedName = filename.toLowerCase()
  const normalizedType = mimeType.toLowerCase()

  return normalizedName.endsWith('.mp4') || normalizedType === 'video/mp4'
}

export function pickVideoSummary(video, channel) {
  return {
    id: video.id,
    title: video.title,
    description: video.description,
    thumbnailUrl: video.thumbnailUrl,
    videoUrl: video.videoUrl,
    visibility: video.visibility,
    uploadDate: video.createdAt,
    updatedAt: video.updatedAt,
    views: video.viewCount,
    likes: video.likeCount,
    dislikes: video.dislikeCount,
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
