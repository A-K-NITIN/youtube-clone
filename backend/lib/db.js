import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createId, hashPassword, nowIso } from './utils.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const dataDirectory = path.join(__dirname, '..', 'data')
const dataFile = path.join(dataDirectory, 'store.json')

const initialData = buildSeedData()

function buildSeedData() {
  const createdAt = nowIso()

  const userOneId = 'user_demo_alex'
  const userTwoId = 'user_demo_maya'
  const channelOneId = 'channel_demo_alex'
  const channelTwoId = 'channel_demo_maya'
  const videoOneId = 'video_demo_react'
  const videoTwoId = 'video_demo_vlog'
  const commentId = 'comment_demo_1'

  return {
    users: [
      {
        id: userOneId,
        email: 'alex@example.com',
        passwordHash: hashPassword('password123'),
        name: 'Alex Carter',
        pictureUrl: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=160&q=80',
        channelId: channelOneId,
        createdAt,
      },
      {
        id: userTwoId,
        email: 'maya@example.com',
        passwordHash: hashPassword('password123'),
        name: 'Maya Singh',
        pictureUrl: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=160&q=80',
        channelId: channelTwoId,
        createdAt,
      },
    ],
    channels: [
      {
        id: channelOneId,
        ownerUserId: userOneId,
        name: 'Alex Carter',
        pictureUrl: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=160&q=80',
        subscriberCount: 1,
        createdAt,
      },
      {
        id: channelTwoId,
        ownerUserId: userTwoId,
        name: 'Maya Singh',
        pictureUrl: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=160&q=80',
        subscriberCount: 1,
        createdAt,
      },
    ],
    videos: [
      {
        id: videoOneId,
        ownerUserId: userOneId,
        channelId: channelOneId,
        filename: 'react-tips.mp4',
        mimeType: 'video/mp4',
        videoUrl: 'https://storage.example.com/videos/react-tips.mp4',
        thumbnailUrl: 'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?auto=format&fit=crop&w=640&q=80',
        title: '5 React Tips I Use Every Day',
        description: 'A quick walkthrough of the React patterns I keep coming back to.',
        visibility: 'public',
        viewCount: 245,
        likeCount: 14,
        dislikeCount: 1,
        createdAt,
        updatedAt: createdAt,
      },
      {
        id: videoTwoId,
        ownerUserId: userTwoId,
        channelId: channelTwoId,
        filename: 'college-vlog.mp4',
        mimeType: 'video/mp4',
        videoUrl: 'https://storage.example.com/videos/college-vlog.mp4',
        thumbnailUrl: 'https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=640&q=80',
        title: 'A Day In My College Life',
        description: 'Come with me from morning class to late-night editing.',
        visibility: 'public',
        viewCount: 412,
        likeCount: 28,
        dislikeCount: 0,
        createdAt,
        updatedAt: createdAt,
      },
    ],
    comments: [
      {
        id: commentId,
        videoId: videoOneId,
        authorUserId: userTwoId,
        content: 'This was super clear. Please do one on state management next.',
        createdAt,
      },
    ],
    subscriptions: [
      {
        id: createId('sub'),
        subscriberUserId: userOneId,
        channelId: channelTwoId,
        createdAt,
      },
      {
        id: createId('sub'),
        subscriberUserId: userTwoId,
        channelId: channelOneId,
        createdAt,
      },
    ],
    reactions: [
      {
        id: createId('reaction'),
        userId: userTwoId,
        videoId: videoOneId,
        value: 'like',
        createdAt,
      },
    ],
    sessions: [],
  }
}

export class Database {
  constructor() {
    this.state = null
    this.writeQueue = Promise.resolve()
  }

  async init() {
    await mkdir(dataDirectory, { recursive: true })

    try {
      const raw = await readFile(dataFile, 'utf8')
      this.state = JSON.parse(raw)
    } catch {
      this.state = initialData
      await this.persist()
    }
  }

  async persist() {
    this.writeQueue = this.writeQueue.then(() =>
      writeFile(dataFile, JSON.stringify(this.state, null, 2), 'utf8'),
    )

    await this.writeQueue
  }

  async update(mutator) {
    const result = mutator(this.state)
    await this.persist()
    return result
  }
}
