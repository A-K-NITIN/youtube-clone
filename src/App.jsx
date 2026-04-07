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

function formatDate(value) {
  if (!value) return 'Just now'
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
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
  const [status, setStatus] = useState({
    type: 'info',
    text: 'Connect to your FastAPI backend to browse, watch, upload, and interact.',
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
      setStatus({ type: 'error', text: error.message })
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
      setStatus({ type: 'error', text: error.message })
    }
  }

  async function loadComments(videoId) {
    if (!videoId) return
    try {
      const data = await apiRequest(`/videos/${videoId}/comments`)
      setComments(data.comments || [])
    } catch (error) {
      setComments([])
      setStatus({ type: 'error', text: error.message })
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
      setStatus({ type: 'error', text: error.message })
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
    if (!selectedVideo && videos.length) {
      loadVideo(videos[0].id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedVideo, videos])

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
      })
      setShowAuthModal(false)
      setLoginForm(EMPTY_LOGIN)
      setSignupForm(EMPTY_SIGNUP)
    } catch (error) {
      setStatus({ type: 'error', text: error.message })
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
      setStatus({ type: 'success', text: 'Profile updated.' })
      await refreshApp()
    } catch (error) {
      setStatus({ type: 'error', text: error.message })
    } finally {
      setBusy((current) => ({ ...current, profile: false }))
    }
  }

  async function handleUploadSubmit(event) {
    event.preventDefault()
    if (!videoFile) {
      setStatus({ type: 'error', text: 'Choose a video file first.' })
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
      setStatus({ type: 'success', text: 'Video published.' })
      await refreshApp()
      await loadVideo(data.video.id)
    } catch (error) {
      setStatus({ type: 'error', text: error.message })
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
      setStatus({
        type: 'success',
        text: `Found ${data.videos.length} result${data.videos.length === 1 ? '' : 's'} for "${data.query}".`,
      })
    } catch (error) {
      setStatus({ type: 'error', text: error.message })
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
      setStatus({ type: 'success', text: 'Reaction updated.' })
    } catch (error) {
      setStatus({ type: 'error', text: error.message })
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
      setStatus({ type: 'success', text: 'Comment posted.' })
    } catch (error) {
      setStatus({ type: 'error', text: error.message })
    } finally {
      setBusy((current) => ({ ...current, comment: false }))
    }
  }

  async function handleDeleteComment(commentId) {
    try {
      await apiRequest(`/comments/${commentId}`, { method: 'DELETE' })
      await loadComments(selectedVideo.id)
      await loadVideo(selectedVideo.id)
      setStatus({ type: 'success', text: 'Comment deleted.' })
    } catch (error) {
      setStatus({ type: 'error', text: error.message })
    }
  }

  async function handleSubscription() {
    if (!selectedChannel) return
    setBusy((current) => ({ ...current, subscribe: true }))
    try {
      await apiRequest(`/channels/${selectedChannel.id}/subscribe`, {
        method: selectedChannel.isSubscribed ? 'DELETE' : 'POST',
      })
      await loadChannel(selectedChannel.id)
      if (token) {
        const feedData = await apiRequest('/feed')
        setFeedVideos(feedData.videos || [])
      }
      setStatus({
        type: 'success',
        text: selectedChannel.isSubscribed
          ? 'Unsubscribed from channel.'
          : 'Subscribed to channel.',
      })
    } catch (error) {
      setStatus({ type: 'error', text: error.message })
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
      setStatus({ type: 'success', text: 'Video deleted.' })
      await refreshApp()
    } catch (error) {
      setStatus({ type: 'error', text: error.message })
    }
  }

  function handleLogout() {
    setToken('')
    setMe(null)
    setFeedVideos([])
    setSelectedChannel(null)
    setStatus({ type: 'info', text: 'Logged out from the saved browser session.' })
  }

  return (
    <div className="yt-shell">
      <header className="yt-topbar">
        <div className="yt-brand">
          <button className="yt-icon-button" type="button">
            ☰
          </button>
          <div className="yt-logo">
            <span className="yt-logo__play">▶</span>
            <span className="yt-logo__text">YouTube</span>
            <span className="yt-logo__tag">CLONE</span>
          </div>
        </div>

        <form className="yt-searchbar" onSubmit={handleSearchSubmit}>
          <input
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search"
          />
          <button type="submit">Search</button>
        </form>

        <div className="yt-userbar">
          {isAuthenticated ? (
            <>
              <button className="yt-pill" onClick={() => setShowStudioPanel((current) => !current)} type="button">
                Create
              </button>
              <button className="yt-account-chip" onClick={handleLogout} type="button">
                <div className="yt-avatar">{getInitials(me?.name || 'You')}</div>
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
          <button
            className={activeView === 'discover' ? 'yt-nav active' : 'yt-nav'}
            onClick={() => setActiveView('discover')}
            type="button"
          >
            Home
          </button>
          <button
            className={activeView === 'feed' ? 'yt-nav active' : 'yt-nav'}
            disabled={!isAuthenticated}
            onClick={() => setActiveView('feed')}
            type="button"
          >
            Subscriptions
          </button>
          <button
            className={activeView === 'shorts' ? 'yt-nav active' : 'yt-nav'}
            onClick={() => setActiveView('shorts')}
            type="button"
          >
            Shorts
          </button>
          <button
            className={activeView === 'history' ? 'yt-nav active' : 'yt-nav'}
            disabled={!isAuthenticated}
            onClick={() => setActiveView('history')}
            type="button"
          >
            History
          </button>
        </aside>

        <main className="yt-content">
          <section className="yt-watch">
            <div className="yt-watch-main">
              {selectedVideo ? (
                <>
                  <div className="yt-player-frame">
                    <video
                      className="yt-player"
                      controls
                      poster={selectedVideo.thumbnailUrl || undefined}
                      src={selectedVideo.videoUrl}
                      onPlay={() => loadVideo(selectedVideo.id, true)}
                    />
                  </div>

                  <h2 className="yt-title">{selectedVideo.title}</h2>

                  <div className="yt-video-bar">
                    <div className="yt-channel-line">
                      <div className="yt-avatar channel">
                        {getInitials(selectedVideo.channel?.name)}
                      </div>
                      <div>
                        <strong>{selectedVideo.channel?.name}</strong>
                        <p>{selectedChannel?.subscriberCount || 0} subscribers</p>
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
                        Like {selectedVideo.likesCount}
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
                        Dislike {selectedVideo.dislikesCount}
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
                      {selectedVideo.viewsCount} views · {formatDate(selectedVideo.createdAt)}
                    </strong>
                    <p>{selectedVideo.description || 'No description yet.'}</p>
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
                            Comment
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
                </>
              ) : (
                <div className="yt-empty">Pick a video to start watching.</div>
              )}
            </div>

            <aside className="yt-watch-rail">
              <div className="yt-rail-card">
                <div className="yt-rail-header">
                  <strong>
                    {activeView === 'feed'
                      ? 'Subscriptions'
                      : activeView === 'shorts'
                        ? 'Shorts'
                        : activeView === 'history'
                          ? 'History'
                          : activeView === 'my-channel'
                            ? 'Your videos'
                        : activeView === 'search'
                          ? `Results for "${searchQuery || searchInput}"`
                          : 'Recommended'}
                  </strong>
                  <span>{busy.app ? 'Refreshing...' : `${visibleVideos.length} videos`}</span>
                </div>

                <div className="yt-suggestions">
                  {visibleVideos.map((video) => (
                    <button
                      key={video.id}
                      className={
                        selectedVideo?.id === video.id
                          ? 'yt-suggestion active'
                          : 'yt-suggestion'
                      }
                      onClick={() => loadVideo(video.id, true)}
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
                          {video.viewsCount} views · {video.visibility}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {isAuthenticated ? (
                <div className="yt-rail-card">
                  <div className="yt-rail-header">
                    <strong>Creator Studio</strong>
                    <span>Upload</span>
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
                      placeholder="Description"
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
                      Publish
                    </button>
                  </form>
                </div>
              ) : null}
            </aside>
          </section>
        </main>
      </div>

      <div className="yt-toast-wrap">
        <p className={`yt-status ${status.type}`}>{status.text}</p>
      </div>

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
        <div className="yt-hidden-panel">
          <div className="yt-hidden-panel__group">
            <strong>Account</strong>
            <form className="yt-form" onSubmit={handleProfileSubmit}>
              <input
                value={profileForm.name}
                onChange={(event) =>
                  setProfileForm({ ...profileForm, name: event.target.value })
                }
                placeholder="Display name"
              />
              <button disabled={busy.profile} type="submit">
                Save profile
              </button>
            </form>
          </div>
          <div className="yt-hidden-panel__group">
            <strong>API base</strong>
            <label className="yt-field">
              Backend
              <input
                value={apiBase}
                onChange={(event) => setApiBase(event.target.value)}
                placeholder="http://localhost:8000/api"
              />
            </label>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export default App
