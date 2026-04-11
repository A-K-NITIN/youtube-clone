import { useEffect, useMemo, useRef, useState } from 'react'
import './App.css'

const API_BASE_DEFAULT =
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api'

const EMPTY_LOGIN = { email: '', password: '' }
const EMPTY_SIGNUP = { email: '', password: '', name: '' }
const EMPTY_PROFILE = { name: '' }
const EMPTY_UPLOAD = {
  title: '',
  description: '',
  visibility: 'public',
  videoType: 'standard',
}
const EMPTY_COMMENT = { content: '' }
const NAV_ITEMS = [
  { id: 'discover', label: 'Home', authOnly: false },
  { id: 'feed', label: 'Subscriptions', authOnly: true },
  { id: 'shorts', label: 'Shorts', authOnly: false },
  { id: 'history', label: 'History', authOnly: true },
  { id: 'my-channel', label: 'Your videos', authOnly: true },
]

function formatDate(value) {
  if (!value) return 'Just now'
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function formatRelativeDate(value) {
  if (!value) return 'Just now'
  const createdAt = new Date(value).getTime()
  const diffHours = Math.round((createdAt - Date.now()) / (1000 * 60 * 60))
  const formatter = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

  if (Math.abs(diffHours) < 24) return formatter.format(diffHours, 'hour')
  const diffDays = Math.round(diffHours / 24)
  if (Math.abs(diffDays) < 30) return formatter.format(diffDays, 'day')
  const diffMonths = Math.round(diffDays / 30)
  if (Math.abs(diffMonths) < 12) return formatter.format(diffMonths, 'month')
  return formatter.format(Math.round(diffMonths / 12), 'year')
}

function formatCount(value) {
  const count = Number(value || 0)
  if (count >= 1000000) return `${(count / 1000000).toFixed(count >= 10000000 ? 0 : 1)}M`
  if (count >= 1000) return `${(count / 1000).toFixed(count >= 10000 ? 0 : 1)}K`
  return `${count}`
}

function getInitials(name = '') {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')
}

function App() {
  const [apiBase, setApiBase] = useState(
    () => localStorage.getItem('yt_clone_api_base') || API_BASE_DEFAULT,
  )
  const [token, setToken] = useState(
    () => localStorage.getItem('yt_clone_token') || '',
  )
  const [authMode, setAuthMode] = useState('login')
  const [loginForm, setLoginForm] = useState(EMPTY_LOGIN)
  const [signupForm, setSignupForm] = useState(EMPTY_SIGNUP)
  const [profileForm, setProfileForm] = useState(EMPTY_PROFILE)
  const [uploadForm, setUploadForm] = useState(EMPTY_UPLOAD)
  const [videoFile, setVideoFile] = useState(null)
  const [thumbnailFile, setThumbnailFile] = useState(null)
  const [commentForm, setCommentForm] = useState(EMPTY_COMMENT)
  const [searchInput, setSearchInput] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [videos, setVideos] = useState([])
  const [myChannelVideos, setMyChannelVideos] = useState([])
  const [feedVideos, setFeedVideos] = useState([])
  const [historyVideos, setHistoryVideos] = useState([])
  const [shortVideos, setShortVideos] = useState([])
  const [searchResults, setSearchResults] = useState([])
  const [selectedVideo, setSelectedVideo] = useState(null)
  const [selectedChannel, setSelectedChannel] = useState(null)
  const [comments, setComments] = useState([])
  const [me, setMe] = useState(null)
  const [activeView, setActiveView] = useState('discover')
  const [showAuthModal, setShowAuthModal] = useState(false)
  const [showStudioPanel, setShowStudioPanel] = useState(false)
  const [showAccountPanel, setShowAccountPanel] = useState(false)
  const [showProfileEditor, setShowProfileEditor] = useState(false)
  const [showBackendEditor, setShowBackendEditor] = useState(false)
  const [sidebarCompact, setSidebarCompact] = useState(false)
  const [status, setStatus] = useState({
    type: 'info',
    text: 'Browse the catalog, search videos, and sign in when you want to comment or upload.',
    open: true,
  })
  const [busy, setBusy] = useState({
    auth: false,
    app: false,
    profile: false,
    upload: false,
    comment: false,
    reaction: false,
    subscribe: false,
  })
  const viewedRef = useRef(new Set())

  const isAuthenticated = Boolean(token)
  const visibleVideos = useMemo(() => {
    if (activeView === 'feed') return feedVideos
    if (activeView === 'shorts') return shortVideos
    if (activeView === 'history') return historyVideos
    if (activeView === 'search') return searchResults
    if (activeView === 'my-channel') return myChannelVideos
    return videos
  }, [activeView, feedVideos, historyVideos, myChannelVideos, searchResults, shortVideos, videos])

  function showStatus(type, text) {
    setStatus({ type, text, open: true })
  }

  async function apiRequest(path, options = {}) {
    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    }

    if (token) {
      headers.Authorization = `Bearer ${token}`
    }

    const response = await fetch(`${apiBase}${path}`, { ...options, headers })
    if (response.status === 204) return null
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      throw new Error(data.detail || 'Request failed')
    }
    return data
  }

  async function refreshApp() {
    setBusy((current) => ({ ...current, app: true }))
    try {
      const [videosData, shortsData] = await Promise.all([
        apiRequest('/videos'),
        apiRequest('/shorts'),
      ])
      setVideos(videosData.videos || [])
      setShortVideos(shortsData.videos || [])

      if (token) {
        const [meData, feedData, historyData] = await Promise.all([
          apiRequest('/me'),
          apiRequest('/feed'),
          apiRequest('/history'),
        ])
        setMe(meData.user)
        setProfileForm({
          name: meData.user?.name || '',
        })
        setFeedVideos(feedData.videos || [])
        setHistoryVideos(historyData.videos || [])
        if (meData.user?.channel?.id) {
          const channelData = await apiRequest(`/channels/${meData.user.channel.id}`)
          setMyChannelVideos(channelData.channel?.videos || [])
        } else {
          setMyChannelVideos([])
        }
      } else {
        setMe(null)
        setFeedVideos([])
        setHistoryVideos([])
        setMyChannelVideos([])
      }
    } catch (error) {
      showStatus('error', error.message)
    } finally {
      setBusy((current) => ({ ...current, app: false }))
    }
  }

  async function loadChannel(channelId) {
    if (!channelId) return
    try {
      const data = await apiRequest(`/channels/${channelId}`)
      setSelectedChannel(data.channel)
    } catch (error) {
      showStatus('error', error.message)
    }
  }

  async function loadComments(videoId) {
    if (!videoId) return
    try {
      const data = await apiRequest(`/videos/${videoId}/comments`)
      setComments(data.comments || [])
    } catch (error) {
      setComments([])
      showStatus('error', error.message)
    }
  }

  async function loadVideo(videoId, shouldCountView = false) {
    try {
      const data = await apiRequest(`/videos/${videoId}`)
      setSelectedVideo(data.video)
      loadChannel(data.video?.channel?.id)
      loadComments(videoId)

      if (shouldCountView && !viewedRef.current.has(videoId)) {
        viewedRef.current.add(videoId)
        const viewData = await apiRequest(`/videos/${videoId}/view`, {
          method: 'POST',
        })
        setSelectedVideo((current) =>
          current && current.id === videoId
            ? { ...current, viewsCount: viewData.viewsCount }
            : current,
        )
      }
    } catch (error) {
      showStatus('error', error.message)
    }
  }

  useEffect(() => {
    localStorage.setItem('yt_clone_api_base', apiBase)
  }, [apiBase])

  useEffect(() => {
    if (token) {
      localStorage.setItem('yt_clone_token', token)
    } else {
      localStorage.removeItem('yt_clone_token')
    }
  }, [token])

  useEffect(() => {
    refreshApp()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, apiBase])

  useEffect(() => {
    if (!visibleVideos.length) {
      setSelectedVideo(null)
      setSelectedChannel(null)
      setComments([])
      return
    }
    if (selectedVideo && !visibleVideos.some((video) => video.id === selectedVideo.id)) {
      setSelectedVideo(null)
      setSelectedChannel(null)
      setComments([])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeView, selectedVideo, visibleVideos])

  async function handleAuthSubmit(event) {
    event.preventDefault()
    const path = authMode === 'login' ? '/auth/login' : '/auth/signup'
    const payload = authMode === 'login' ? loginForm : signupForm
    setBusy((current) => ({ ...current, auth: true }))
    try {
      const data = await apiRequest(path, {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      setToken(data.token)
      setMe(data.user)
      setProfileForm({
        name: data.user?.name || '',
      })
      setStatus({
        type: 'success',
        text:
          authMode === 'login'
            ? `Welcome back, ${data.user.name}.`
            : `Created channel for ${data.user.name}.`,
        open: true,
      })
      setShowAuthModal(false)
      setLoginForm(EMPTY_LOGIN)
      setSignupForm(EMPTY_SIGNUP)
    } catch (error) {
      showStatus('error', error.message)
    } finally {
      setBusy((current) => ({ ...current, auth: false }))
    }
  }

  async function handleProfileSubmit(event) {
    event.preventDefault()
    setBusy((current) => ({ ...current, profile: true }))
    try {
      const data = await apiRequest('/me', {
        method: 'PATCH',
        body: JSON.stringify(profileForm),
      })
      setMe(data.user)
      showStatus('success', 'Profile updated.')
      await refreshApp()
    } catch (error) {
      showStatus('error', error.message)
    } finally {
      setBusy((current) => ({ ...current, profile: false }))
    }
  }

  async function handleUploadSubmit(event) {
    event.preventDefault()
    if (!videoFile) {
      showStatus('error', 'Choose a video file first.')
      return
    }
    setBusy((current) => ({ ...current, upload: true }))
    try {
      const formData = new FormData()
      formData.append('title', uploadForm.title)
      formData.append('description', uploadForm.description)
      formData.append('visibility', uploadForm.visibility)
      formData.append('videoType', uploadForm.videoType)
      formData.append('videoFile', videoFile)
      if (thumbnailFile) {
        formData.append('thumbnailFile', thumbnailFile)
      }

      const response = await fetch(`${apiBase}/videos`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(data.detail || 'Upload failed')
      }
      setUploadForm(EMPTY_UPLOAD)
      setVideoFile(null)
      setThumbnailFile(null)
      setActiveView('my-channel')
      showStatus('success', 'Video published.')
      await refreshApp()
      await loadVideo(data.video.id)
    } catch (error) {
      showStatus('error', error.message)
    } finally {
      setBusy((current) => ({ ...current, upload: false }))
    }
  }

  async function handleSearchSubmit(event) {
    event.preventDefault()
    if (!searchInput.trim()) return
    try {
      const data = await apiRequest(
        `/search?q=${encodeURIComponent(searchInput.trim())}`,
      )
      setSearchQuery(data.query)
      setSearchResults(data.videos || [])
      setActiveView('search')
      if (data.videos?.length) {
        loadVideo(data.videos[0].id)
      }
      showStatus(
        'success',
        `Found ${data.videos.length} result${data.videos.length === 1 ? '' : 's'} for "${data.query}".`,
      )
    } catch (error) {
      showStatus('error', error.message)
    }
  }

  async function handleReaction(value) {
    if (!selectedVideo) return
    setBusy((current) => ({ ...current, reaction: true }))
    try {
      const nextValue = selectedVideo.viewerReaction === value ? null : value
      const data = await apiRequest(`/videos/${selectedVideo.id}/reaction`, {
        method: 'POST',
        body: JSON.stringify({ value: nextValue }),
      })
      setSelectedVideo(data.video)
      showStatus('success', 'Reaction updated.')
    } catch (error) {
      showStatus('error', error.message)
    } finally {
      setBusy((current) => ({ ...current, reaction: false }))
    }
  }

  async function handleCommentSubmit(event) {
    event.preventDefault()
    if (!selectedVideo) return
    setBusy((current) => ({ ...current, comment: true }))
    try {
      await apiRequest(`/videos/${selectedVideo.id}/comments`, {
        method: 'POST',
        body: JSON.stringify(commentForm),
      })
      setCommentForm(EMPTY_COMMENT)
      await loadComments(selectedVideo.id)
      await loadVideo(selectedVideo.id)
      showStatus('success', 'Comment posted.')
    } catch (error) {
      showStatus('error', error.message)
    } finally {
      setBusy((current) => ({ ...current, comment: false }))
    }
  }

  async function handleDeleteComment(commentId) {
    try {
      await apiRequest(`/comments/${commentId}`, { method: 'DELETE' })
      await loadComments(selectedVideo.id)
      await loadVideo(selectedVideo.id)
      showStatus('success', 'Comment deleted.')
    } catch (error) {
      showStatus('error', error.message)
    }
  }

  async function handleSubscription() {
    if (!selectedChannel) return
    setBusy((current) => ({ ...current, subscribe: true }))
    try {
      const wasSubscribed = selectedChannel.isSubscribed
      await apiRequest(`/channels/${selectedChannel.id}/subscribe`, {
        method: wasSubscribed ? 'DELETE' : 'POST',
      })
      await loadChannel(selectedChannel.id)
      if (token) {
        const feedData = await apiRequest('/feed')
        setFeedVideos(feedData.videos || [])
      }
      showStatus('success', wasSubscribed ? 'Unsubscribed from channel.' : 'Subscribed to channel.')
      if (activeView === 'feed') {
        setActiveView('feed')
      }
    } catch (error) {
      showStatus('error', error.message)
    } finally {
      setBusy((current) => ({ ...current, subscribe: false }))
    }
  }

  async function handleDeleteVideo() {
    if (!selectedVideo) return
    try {
      await apiRequest(`/videos/${selectedVideo.id}`, { method: 'DELETE' })
      setSelectedVideo(null)
      setComments([])
      showStatus('success', 'Video deleted.')
      await refreshApp()
    } catch (error) {
      showStatus('error', error.message)
    }
  }

  function handleLogout() {
    setToken('')
    setMe(null)
    setFeedVideos([])
    setHistoryVideos([])
    setSelectedChannel(null)
    setActiveView('discover')
    setShowStudioPanel(false)
    setShowAccountPanel(false)
    setShowProfileEditor(false)
    setShowBackendEditor(false)
    showStatus('info', 'Logged out from this browser session.')
  }

  function handleViewChange(nextView) {
    setActiveView(nextView)
    setSelectedVideo(null)
    setSelectedChannel(null)
    setComments([])
    setShowStudioPanel(false)
    setShowAccountPanel(false)
    setShowProfileEditor(false)
    setShowBackendEditor(false)
  }

  function handleOpenVideo(videoId) {
    loadVideo(videoId, true)
  }

  return (
    <div className={`yt-shell ${sidebarCompact ? 'is-sidebar-compact' : ''}`}>
      <header className="yt-topbar">
        <div className="yt-brand">
          <button
            aria-label="Toggle sidebar"
            className="yt-icon-button"
            onClick={() => setSidebarCompact((current) => !current)}
            type="button"
          >
            ☰
          </button>
          <button className="yt-logo-button" onClick={() => handleViewChange('discover')} type="button">
            <div className="yt-logo">
            <span className="yt-logo__play">▶</span>
            <span className="yt-logo__text">YouTube</span>
            <span className="yt-logo__tag">CLONE</span>
            </div>
          </button>
        </div>

        <form className="yt-searchbar" onSubmit={handleSearchSubmit}>
          <span className="yt-searchbar__icon">⌕</span>
          <input
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search videos, channels, and topics"
          />
          <button type="submit">Search</button>
        </form>

        <div className="yt-userbar">
          {isAuthenticated ? (
            <>
              <button
                className="yt-pill"
                onClick={() => handleViewChange('my-channel')}
                type="button"
              >
                Upload
              </button>
              <button
                className={`yt-account-chip ${showAccountPanel ? 'is-active' : ''}`}
                onClick={() => {
                  setShowAccountPanel((current) => !current)
                  setShowProfileEditor(false)
                  setShowBackendEditor(false)
                }}
                type="button"
              >
                <div className="yt-avatar">{getInitials(me?.name || 'You')}</div>
                <span>{me?.name || 'Your channel'}</span>
              </button>
            </>
          ) : (
            <button className="yt-signin" onClick={() => setShowAuthModal(true)} type="button">
              Sign in
            </button>
          )}
        </div>
      </header>

      <div className="yt-layout">
        <aside className="yt-sidebar">
          <div className="yt-sidebar__section">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                className={activeView === item.id ? 'yt-nav active' : 'yt-nav'}
                disabled={item.authOnly && !isAuthenticated}
                onClick={() => handleViewChange(item.id)}
                type="button"
              >
                {item.label}
              </button>
            ))}
          </div>

          {!isAuthenticated ? (
            <div className="yt-sidebar-card">
              <strong>Sign in to like videos, comment, and subscribe.</strong>
              <button className="yt-signin yt-signin--sidebar" onClick={() => setShowAuthModal(true)} type="button">
                Sign in
              </button>
            </div>
          ) : null}
        </aside>

        <main className="yt-content">
          {selectedVideo ? (
            <section className="yt-watch">
              <div className="yt-watch-main">
                  <div className="yt-player-frame">
                    <video
                      className="yt-player"
                      controls
                      poster={selectedVideo.thumbnailUrl || undefined}
                      src={selectedVideo.videoUrl}
                      onPlay={() => loadVideo(selectedVideo.id, true)}
                    />
                  </div>

                  <div className="yt-watch-card">
                    <h2 className="yt-title">{selectedVideo.title}</h2>

                    <div className="yt-video-bar">
                      <div className="yt-channel-line">
                        <div className="yt-avatar channel">
                          {getInitials(selectedVideo.channel?.name)}
                        </div>
                        <div className="yt-channel-copy">
                          <strong>{selectedVideo.channel?.name}</strong>
                          <p>{formatCount(selectedChannel?.subscriberCount || 0)} subscribers</p>
                        </div>
                        {isAuthenticated && selectedChannel && !selectedChannel.isOwner ? (
                          <button
                            className="yt-subscribe"
                            disabled={busy.subscribe}
                            onClick={handleSubscription}
                            type="button"
                          >
                            {selectedChannel.isSubscribed ? 'Subscribed' : 'Subscribe'}
                          </button>
                        ) : null}
                      </div>

                      <div className="yt-actions">
                        <button
                          className={
                            selectedVideo.viewerReaction === 'like'
                              ? 'yt-action active'
                              : 'yt-action'
                          }
                          disabled={!isAuthenticated || busy.reaction}
                          onClick={() => handleReaction('like')}
                          type="button"
                        >
                          👍 {formatCount(selectedVideo.likesCount)}
                        </button>
                        <button
                          className={
                            selectedVideo.viewerReaction === 'dislike'
                              ? 'yt-action active'
                              : 'yt-action'
                          }
                          disabled={!isAuthenticated || busy.reaction}
                          onClick={() => handleReaction('dislike')}
                          type="button"
                        >
                          👎 {formatCount(selectedVideo.dislikesCount)}
                        </button>
                        {isAuthenticated && me?.channel?.id === selectedVideo.channel?.id ? (
                          <button className="yt-action danger" onClick={handleDeleteVideo} type="button">
                            Delete
                          </button>
                        ) : null}
                      </div>
                    </div>

                    <div className="yt-description">
                      <strong>
                        {formatCount(selectedVideo.viewsCount)} views · {formatRelativeDate(selectedVideo.createdAt)}
                      </strong>
                      <p>{selectedVideo.description || 'No description yet.'}</p>
                      <span className="yt-description__date">{formatDate(selectedVideo.createdAt)}</span>
                    </div>
                  </div>

                  <section className="yt-comments">
                    <div className="yt-comments__head">
                      <h3>{comments.length} Comments</h3>
                    </div>

                    {isAuthenticated ? (
                      <form className="yt-comment-form" onSubmit={handleCommentSubmit}>
                        <div className="yt-avatar">{getInitials(me?.name)}</div>
                        <div className="yt-comment-form__body">
                          <textarea
                            rows="3"
                            value={commentForm.content}
                            onChange={(event) =>
                              setCommentForm({ content: event.target.value })
                            }
                            placeholder="Add a comment..."
                          />
                          <button disabled={busy.comment} type="submit">
                            {busy.comment ? 'Posting...' : 'Comment'}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <p className="yt-muted-note">Sign in to join the conversation.</p>
                    )}

                    <div className="yt-comment-list">
                      {comments.map((comment) => (
                        <article key={comment.id} className="yt-comment">
                          <div className="yt-avatar">{getInitials(comment.author?.name)}</div>
                          <div className="yt-comment__body">
                            <div className="yt-comment__meta">
                              <strong>{comment.author?.name || 'Unknown user'}</strong>
                              <span>{formatDate(comment.createdAt)}</span>
                            </div>
                            <p>{comment.content}</p>
                            {comment.author?.id === me?.id ? (
                              <button
                                className="yt-link"
                                onClick={() => handleDeleteComment(comment.id)}
                                type="button"
                              >
                                Delete
                              </button>
                            ) : null}
                          </div>
                        </article>
                      ))}
                    </div>
                  </section>
              </div>

              <aside className="yt-watch-rail">
                <div className="yt-suggestions">
                  {visibleVideos.map((video) => (
                    <button
                      key={video.id}
                      className={
                        selectedVideo?.id === video.id
                          ? 'yt-suggestion active'
                          : 'yt-suggestion'
                      }
                      onClick={() => handleOpenVideo(video.id)}
                      type="button"
                    >
                      <div
                        className="yt-thumb"
                        style={{
                          backgroundImage: video.thumbnailUrl
                            ? `url(${video.thumbnailUrl})`
                            : undefined,
                        }}
                      >
                        {!video.thumbnailUrl ? <span>16:9</span> : null}
                      </div>
                      <div className="yt-suggestion__meta">
                        <strong>{video.title}</strong>
                        <span>{video.channel?.name}</span>
                        <span>
                          {formatCount(video.viewsCount)} views · {formatRelativeDate(video.createdAt)}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </aside>
            </section>
          ) : (
            <section className="yt-browse">
              {visibleVideos.length ? (
                <div className={activeView === 'shorts' ? 'yt-video-grid shorts' : 'yt-video-grid'}>
                  {visibleVideos.map((video) => (
                    <button
                      key={video.id}
                      className={activeView === 'shorts' ? 'yt-feed-card yt-feed-card--short' : 'yt-feed-card'}
                      onClick={() => handleOpenVideo(video.id)}
                      type="button"
                    >
                      <div
                        className={activeView === 'shorts' ? 'yt-feed-thumb yt-feed-thumb--short' : 'yt-feed-thumb'}
                        style={{
                          backgroundImage: video.thumbnailUrl
                            ? `url(${video.thumbnailUrl})`
                            : undefined,
                        }}
                      >
                        {!video.thumbnailUrl ? <span>16:9</span> : null}
                      </div>
                      <div className="yt-feed-meta">
                        <div className="yt-avatar channel">
                          {getInitials(video.channel?.name)}
                        </div>
                        <div className="yt-feed-copy">
                          <strong>{video.title}</strong>
                          <span>{video.channel?.name || 'Unknown channel'}</span>
                          <span>
                            {formatCount(video.viewsCount)} views · {formatRelativeDate(video.createdAt)}
                          </span>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="yt-empty">
                  <strong>No videos here yet.</strong>
                  <p>
                    {activeView === 'feed'
                      ? 'Subscribe to channels to fill your subscriptions feed.'
                      : activeView === 'history'
                        ? 'Watch a few videos while signed in and they will appear here.'
                        : activeView === 'shorts'
                          ? 'Upload or add a short video to see it here.'
                          : 'Upload a video or switch to another section.'}
                  </p>
                </div>
              )}

              {isAuthenticated && activeView === 'my-channel' ? (
                <div className="yt-studio-drawer">
                  <div className="yt-rail-header">
                    <strong>Upload video</strong>
                    <button className="yt-link-button" onClick={() => setShowStudioPanel((current) => !current)} type="button">
                      {showStudioPanel ? 'Hide' : 'Open'}
                    </button>
                  </div>
                  <form className={`yt-form ${showStudioPanel ? '' : 'is-collapsed'}`} onSubmit={handleUploadSubmit}>
                    <input
                      value={uploadForm.title}
                      onChange={(event) =>
                        setUploadForm({ ...uploadForm, title: event.target.value })
                      }
                      placeholder="Video title"
                    />
                    <textarea
                      rows="3"
                      value={uploadForm.description}
                      onChange={(event) =>
                        setUploadForm({
                          ...uploadForm,
                          description: event.target.value,
                        })
                      }
                      placeholder="Tell viewers what this video is about"
                    />
                    <label className="yt-field">
                      Video file
                      <input
                        accept="video/mp4,.mp4"
                        onChange={(event) => setVideoFile(event.target.files?.[0] || null)}
                        type="file"
                      />
                    </label>
                    <label className="yt-field">
                      Thumbnail file
                      <input
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(event) => setThumbnailFile(event.target.files?.[0] || null)}
                        type="file"
                      />
                    </label>
                    <div className="yt-inline-fields">
                      <select
                        value={uploadForm.videoType}
                        onChange={(event) =>
                          setUploadForm({
                            ...uploadForm,
                            videoType: event.target.value,
                          })
                        }
                      >
                        <option value="standard">Standard</option>
                        <option value="short">Short</option>
                      </select>
                      <select
                        value={uploadForm.visibility}
                        onChange={(event) =>
                          setUploadForm({
                            ...uploadForm,
                            visibility: event.target.value,
                          })
                        }
                      >
                        <option value="public">Public</option>
                        <option value="private">Private</option>
                      </select>
                      <div className="yt-file-note">
                        {videoFile ? videoFile.name : 'MP4 only'}
                      </div>
                    </div>
                    <button disabled={busy.upload} type="submit">
                      {busy.upload ? 'Publishing...' : 'Publish'}
                    </button>
                  </form>
                </div>
              ) : null}
            </section>
          )}
        </main>
      </div>

      {status.open ? (
      <div className="yt-toast-wrap" aria-live="polite">
        <div className={`yt-status yt-status-card ${status.type}`}>
          <div>
            <strong className="yt-status-title">
              {status.type === 'error'
                ? 'Something went wrong'
                : status.type === 'success'
                  ? 'Done'
                  : 'Notice'}
            </strong>
            <p className="yt-status-message">{status.text}</p>
          </div>
          <button
            className="yt-status-close"
            onClick={() => setStatus((current) => ({ ...current, open: false }))}
            type="button"
          >
            Close
          </button>
        </div>
      </div>
      ) : null}

      {showAuthModal ? (
        <div className="yt-modal-backdrop" onClick={() => setShowAuthModal(false)} role="presentation">
          <div className="yt-auth-modal" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true">
            <div className="yt-card-head">
              <div>
                <strong>{authMode === 'login' ? 'Sign in to YouTube Clone' : 'Create your channel'}</strong>
                <p className="yt-modal-note">
                  {authMode === 'login'
                    ? 'Access likes, comments, subscriptions, and your channel.'
                    : 'Start uploading videos and building your homepage feed.'}
                </p>
              </div>
              <button className="yt-link" onClick={() => setShowAuthModal(false)} type="button">
                Close
              </button>
            </div>
            <form className="yt-form" onSubmit={handleAuthSubmit}>
              {authMode === 'signup' ? (
                <input
                  value={signupForm.name}
                  onChange={(event) =>
                    setSignupForm({ ...signupForm, name: event.target.value })
                  }
                  placeholder="Channel name"
                />
              ) : null}
              <input
                type="email"
                value={authMode === 'login' ? loginForm.email : signupForm.email}
                onChange={(event) =>
                  authMode === 'login'
                    ? setLoginForm({ ...loginForm, email: event.target.value })
                    : setSignupForm({ ...signupForm, email: event.target.value })
                }
                placeholder="Email"
              />
              <input
                type="password"
                value={authMode === 'login' ? loginForm.password : signupForm.password}
                onChange={(event) =>
                  authMode === 'login'
                    ? setLoginForm({
                        ...loginForm,
                        password: event.target.value,
                      })
                    : setSignupForm({
                        ...signupForm,
                        password: event.target.value,
                      })
                }
                placeholder="Password"
              />
              <div className="yt-modal-actions">
                <button
                  className="yt-link"
                  onClick={() =>
                    setAuthMode((current) => (current === 'login' ? 'signup' : 'login'))
                  }
                  type="button"
                >
                  {authMode === 'login' ? 'Create account instead' : 'Use sign in instead'}
                </button>
                <button disabled={busy.auth} type="submit">
                  {busy.auth ? 'Please wait...' : authMode === 'login' ? 'Sign in' : 'Create'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {isAuthenticated ? (
        <div
          className={`yt-account-menu-backdrop ${showAccountPanel ? 'is-open' : ''}`}
          onClick={() => setShowAccountPanel(false)}
          role="presentation"
        >
          <div
            className={`yt-hidden-panel ${showAccountPanel ? 'is-open' : ''}`}
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="false"
          >
          <div className="yt-hidden-panel__group">
            <strong>Account</strong>
            <div className="yt-account-summary">
              <div className="yt-avatar">{getInitials(me?.name || 'You')}</div>
              <div>
                <strong>{me?.name || 'Your channel'}</strong>
                <p>{me?.email || 'Signed in'}</p>
              </div>
            </div>
            <div className="yt-account-menu">
              <button
                className="yt-account-menu__item"
                onClick={() => setShowProfileEditor((current) => !current)}
                type="button"
              >
                <span>Edit profile</span>
                <span>{showProfileEditor ? '−' : '+'}</span>
              </button>
              {showProfileEditor ? (
                <form className="yt-form yt-account-form" onSubmit={handleProfileSubmit}>
                  <input
                    value={profileForm.name}
                    onChange={(event) =>
                      setProfileForm({ ...profileForm, name: event.target.value })
                    }
                    placeholder="Display name"
                  />
                  <button disabled={busy.profile} type="submit">
                    {busy.profile ? 'Saving...' : 'Save profile'}
                  </button>
                </form>
              ) : null}
            </div>
          </div>
          <div className="yt-hidden-panel__group">
            <div className="yt-account-menu">
              <button
                className="yt-account-menu__item"
                onClick={() => setShowBackendEditor((current) => !current)}
                type="button"
              >
                <span>Backend settings</span>
                <span>{showBackendEditor ? '−' : '+'}</span>
              </button>
              {showBackendEditor ? (
                <label className="yt-field yt-account-form">
                  Backend API
                  <input
                    value={apiBase}
                    onChange={(event) => setApiBase(event.target.value)}
                    placeholder="http://localhost:8000/api"
                  />
                </label>
              ) : null}
            </div>
          </div>
          <div className="yt-account-actions">
            <button className="yt-logout" onClick={handleLogout} type="button">
              Log out
            </button>
          </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export default App
