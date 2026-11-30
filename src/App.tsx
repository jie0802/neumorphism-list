import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowsClockwise,
  Check,
  CheckCircle,
  Cloud,
  CloudCheck,
  CloudWarning,
  Copy,
  LinkSimple,
  ListChecks,
  Moon,
  Plus,
  ShareNetwork,
  SignOut,
  Sparkle,
  Sun,
  Trash,
} from '@phosphor-icons/react'

interface Task {
  id: string
  title: string
  completed: boolean
  createdAt: number
}

type FilterType = 'all' | 'active' | 'completed'
type SyncState = 'local' | 'syncing' | 'synced' | 'error'

const STORAGE_KEY = 'softtask-neumorphic-todos-v1'
const THEME_KEY = 'softtask-theme'
const SYNC_CODE_KEY = 'list-sync-code-v1'

const DEFAULT_TASKS: Task[] = [
  {
    id: 'seed-1',
    title: '体验新拟态（Neumorphism）柔和阴影质感',
    completed: true,
    createdAt: 1700000001000,
  },
  {
    id: 'seed-2',
    title: '在上方凹陷输入框添加一条新任务',
    completed: false,
    createdAt: 1700000002000,
  },
  {
    id: 'seed-3',
    title: '点击右上角「云同步」设置口令，实现 iPhone 与 Windows 多端同步',
    completed: false,
    createdAt: 1700000003000,
  },
]

const SEED_IDS = new Set(DEFAULT_TASKS.map((t) => t.id))

function loadInitialTasks(): Task[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_TASKS
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : DEFAULT_TASKS
  } catch {
    return DEFAULT_TASKS
  }
}

function getInitialSyncCode(): string {
  try {
    const params = new URLSearchParams(window.location.search)
    const fromUrl = params.get('sync')?.trim()
    if (fromUrl && fromUrl.length >= 4 && fromUrl.length <= 64) {
      localStorage.setItem(SYNC_CODE_KEY, fromUrl)
      window.history.replaceState({}, '', window.location.pathname)
      return fromUrl
    }
    return localStorage.getItem(SYNC_CODE_KEY)?.trim() || ''
  } catch {
    return ''
  }
}

function generateSyncCode(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'
  const bytes = new Uint8Array(10)
  crypto.getRandomValues(bytes)
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length])
  return `list-${chars.slice(0, 5).join('')}-${chars.slice(5).join('')}`
}

function mergeTasks(localTasks: Task[], cloudTasks: Task[]): Task[] {
  const onlySeedsLocally =
    localTasks.length > 0 && localTasks.every((t) => SEED_IDS.has(t.id))
  if (onlySeedsLocally) return cloudTasks

  const byId = new Map<string, Task>()
  for (const task of cloudTasks) {
    byId.set(task.id, task)
  }
  for (const task of localTasks) {
    if (!SEED_IDS.has(task.id) && !byId.has(task.id)) {
      byId.set(task.id, task)
    }
  }
  return Array.from(byId.values()).sort((a, b) => b.createdAt - a.createdAt)
}

export default function App() {
  const [tasks, setTasks] = useState<Task[]>(loadInitialTasks)
  const [inputValue, setInputValue] = useState('')
  const [filter, setFilter] = useState<FilterType>('all')
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'
    } catch {
      return 'light'
    }
  })

  const [syncCode, setSyncCode] = useState<string>(getInitialSyncCode)
  const [draftCode, setDraftCode] = useState('')
  const [syncPanelOpen, setSyncPanelOpen] = useState(false)
  const [showCode, setShowCode] = useState(false)
  const [syncState, setSyncState] = useState<SyncState>(() =>
    getInitialSyncCode() ? 'syncing' : 'local',
  )
  const [syncNotice, setSyncNotice] = useState<{ text: string; isError?: boolean } | null>(
    null,
  )

  const tasksRef = useRef<Task[]>(tasks)
  tasksRef.current = tasks

  const lastCloudUpdatedAtRef = useRef<number>(0)
  const isPushingRef = useRef<boolean>(false)
  const pushTimerRef = useRef<number | null>(null)
  const noticeTimerRef = useRef<number | null>(null)

  const showNotice = useCallback((text: string, isError = false) => {
    setSyncNotice({ text, isError })
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = window.setTimeout(() => {
      setSyncNotice(null)
    }, 3600)
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks))
    } catch {
      // Ignore storage quota errors
    }
  }, [tasks])

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    const themeMeta = document.querySelector('meta[name="theme-color"]')
    if (themeMeta) {
      themeMeta.setAttribute('content', theme === 'dark' ? '#232832' : '#e6ebf2')
    }
    try {
      localStorage.setItem(THEME_KEY, theme)
    } catch {
      // Ignore storage errors
    }
  }, [theme])

  const pushTasksToCloud = useCallback(async (code: string, nextTasks: Task[]) => {
    if (!code) return
    isPushingRef.current = true
    setSyncState('syncing')
    try {
      const res = await fetch(`/api/sync/${encodeURIComponent(code)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tasks: nextTasks }),
      })
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`)
      }
      const data = (await res.json()) as { updatedAt?: number }
      if (typeof data.updatedAt === 'number') {
        lastCloudUpdatedAtRef.current = data.updatedAt
      }
      setSyncState('synced')
    } catch {
      setSyncState('error')
    } finally {
      isPushingRef.current = false
    }
  }, [])

  const scheduleCloudPush = useCallback(
    (nextTasks: Task[]) => {
      if (!syncCode) return
      if (pushTimerRef.current) window.clearTimeout(pushTimerRef.current)
      setSyncState('syncing')
      pushTimerRef.current = window.setTimeout(() => {
        void pushTasksToCloud(syncCode, nextTasks)
      }, 250)
    },
    [syncCode, pushTasksToCloud],
  )

  const pullFromCloud = useCallback(
    async (code: string, isInitialConnect = false) => {
      if (!code || isPushingRef.current) return
      setSyncState('syncing')
      try {
        const res = await fetch(`/api/sync/${encodeURIComponent(code)}`, {
          cache: 'no-store',
        })
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`)
        }
        const data = (await res.json()) as {
          tasks: Task[] | null
          updatedAt: number
        }

        if (data.tasks === null) {
          // Brand new sync space: seed cloud with local tasks
          await pushTasksToCloud(code, tasksRef.current)
          if (isInitialConnect) {
            showNotice('已创建新的云同步空间并上传当前任务')
          }
          return
        }

        if (isInitialConnect) {
          const merged = mergeTasks(tasksRef.current, data.tasks)
          setTasks(merged)
          lastCloudUpdatedAtRef.current = data.updatedAt
          const mergedDiffers =
            merged.length !== data.tasks.length ||
            merged.some((t, idx) => t.id !== data.tasks?.[idx]?.id)
          if (mergedDiffers) {
            await pushTasksToCloud(code, merged)
          } else {
            setSyncState('synced')
          }
          showNotice('云端任务已同步到本地')
          return
        }

        if (data.updatedAt > lastCloudUpdatedAtRef.current) {
          lastCloudUpdatedAtRef.current = data.updatedAt
          setTasks(data.tasks)
        }
        setSyncState('synced')
      } catch {
        setSyncState('error')
        if (isInitialConnect) {
          showNotice('云同步连接失败，请检查网络或部署配置', true)
        }
      }
    },
    [pushTasksToCloud, showNotice],
  )

  // Initial pull + polling + focus refresh when syncCode is active
  useEffect(() => {
    if (!syncCode) {
      setSyncState('local')
      return
    }

    lastCloudUpdatedAtRef.current = 0
    void pullFromCloud(syncCode, true)

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void pullFromCloud(syncCode, false)
      }
    }

    const onFocus = () => {
      void pullFromCloud(syncCode, false)
    }

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void pullFromCloud(syncCode, false)
      }
    }, 12000)

    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onFocus)

    return () => {
      window.clearInterval(intervalId)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onFocus)
    }
  }, [syncCode, pullFromCloud])

  const commitTasks = useCallback(
    (updater: (prev: Task[]) => Task[]) => {
      setTasks((prev) => {
        const next = updater(prev)
        scheduleCloudPush(next)
        return next
      })
    },
    [scheduleCloudPush],
  )

  const completedCount = useMemo(
    () => tasks.filter((t) => t.completed).length,
    [tasks],
  )
  const activeCount = tasks.length - completedCount
  const progressPercent =
    tasks.length === 0 ? 0 : Math.round((completedCount / tasks.length) * 100)

  const filteredTasks = useMemo(() => {
    if (filter === 'active') return tasks.filter((t) => !t.completed)
    if (filter === 'completed') return tasks.filter((t) => t.completed)
    return tasks
  }, [tasks, filter])

  const handleAddTask = (e: FormEvent) => {
    e.preventDefault()
    const trimmed = inputValue.trim()
    if (!trimmed) return

    const newTask: Task = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      title: trimmed,
      completed: false,
      createdAt: Date.now(),
    }

    commitTasks((prev) => [newTask, ...prev])
    setInputValue('')
  }

  const handleToggleTask = (id: string) => {
    commitTasks((prev) =>
      prev.map((task) =>
        task.id === id ? { ...task, completed: !task.completed } : task,
      ),
    )
  }

  const handleDeleteTask = (id: string) => {
    commitTasks((prev) => prev.filter((task) => task.id !== id))
  }

  const handleClearCompleted = () => {
    commitTasks((prev) => prev.filter((task) => !task.completed))
  }

  const handleConnectSync = (e: FormEvent) => {
    e.preventDefault()
    const trimmed = draftCode.trim()
    if (trimmed.length < 4 || trimmed.length > 64) {
      showNotice('同步口令需为 4~64 位字符', true)
      return
    }
    try {
      localStorage.setItem(SYNC_CODE_KEY, trimmed)
    } catch {
      // Ignore storage errors
    }
    setSyncCode(trimmed)
    setDraftCode('')
  }

  const handleDisconnectSync = () => {
    if (pushTimerRef.current) window.clearTimeout(pushTimerRef.current)
    try {
      localStorage.removeItem(SYNC_CODE_KEY)
    } catch {
      // Ignore storage errors
    }
    setSyncCode('')
    setShowCode(false)
    setSyncState('local')
    showNotice('已退出云同步，当前为本机独立模式')
  }

  const copyText = async (text: string, successMessage: string) => {
    try {
      await navigator.clipboard.writeText(text)
      showNotice(successMessage)
    } catch {
      showNotice('复制失败，请手动复制地址栏链接', true)
    }
  }

  const handleCopySyncLink = () => {
    const url = `${window.location.origin}${window.location.pathname}?sync=${encodeURIComponent(syncCode)}`
    void copyText(url, '已复制同步链接！发给自己手机点开即可自动同步')
  }

  const handleCopyFriendLink = () => {
    const url = `${window.location.origin}${window.location.pathname}`
    void copyText(url, '已复制纯净链接！发给朋友后数据互不干扰')
  }

  const maskedCode = syncCode
    ? `${syncCode.slice(0, 4)}${'•'.repeat(Math.max(4, syncCode.length - 6))}${syncCode.slice(-2)}`
    : ''

  return (
    <main className="app-shell">
      <section className="todo-card" aria-label="List Neumorphic Todo Application">
        <header className="todo-header">
          <div className="brand">
            <div className="brand-icon" aria-hidden="true">
              <ListChecks size={26} weight="duotone" />
            </div>
            <div>
              <h1 className="brand-title">List</h1>
              <p className="brand-subtitle">
                {activeCount === 0 ? '全部任务已完成' : `还有 ${activeCount} 项待办任务`}
              </p>
            </div>
          </div>

          <div className="header-actions">
            <button
              type="button"
              className={`sync-pill ${syncPanelOpen ? 'is-open' : ''} ${
                syncState === 'synced'
                  ? 'is-connected'
                  : syncState === 'error'
                    ? 'is-error'
                    : ''
              }`}
              onClick={() => setSyncPanelOpen((prev) => !prev)}
              aria-expanded={syncPanelOpen}
              aria-label="多端云同步设置"
            >
              {syncState === 'syncing' ? (
                <ArrowsClockwise size={17} className="spin" aria-hidden="true" />
              ) : syncState === 'synced' ? (
                <CloudCheck size={17} weight="duotone" aria-hidden="true" />
              ) : syncState === 'error' ? (
                <CloudWarning size={17} weight="duotone" aria-hidden="true" />
              ) : (
                <Cloud size={17} weight="duotone" aria-hidden="true" />
              )}
              <span>
                {syncState === 'syncing'
                  ? '同步中'
                  : syncState === 'synced'
                    ? '已同步'
                    : syncState === 'error'
                      ? '同步异常'
                      : '云同步'}
              </span>
            </button>

            <button
              type="button"
              className="icon-btn"
              onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
              aria-label={theme === 'light' ? '切换到深色模式' : '切换到浅色模式'}
              title={theme === 'light' ? '深色模式' : '浅色模式'}
            >
              {theme === 'light' ? (
                <Moon size={20} weight="duotone" aria-hidden="true" />
              ) : (
                <Sun size={20} weight="duotone" aria-hidden="true" />
              )}
            </button>
          </div>
        </header>

        {syncPanelOpen && (
          <section className="sync-panel" aria-label="云同步管理面板">
            <div className="sync-panel-header">
              <h2 className="sync-panel-title">
                <span
                  className={`sync-dot ${
                    syncState === 'synced'
                      ? 'is-online'
                      : syncState === 'error'
                        ? 'is-error'
                        : ''
                  }`}
                  aria-hidden="true"
                />
                {syncCode ? '多端云同步已开启' : '开启 iPhone & Windows 多端同步'}
              </h2>
            </div>

            {!syncCode ? (
              <>
                <p className="sync-desc">
                  在手机和电脑输入同一个同步口令即可实时同步；把普通网址发给朋友时，朋友各自使用本地清单，互不干扰。
                </p>
                <form className="sync-connect-form" onSubmit={handleConnectSync}>
                  <div className="sync-input-row">
                    <input
                      type="text"
                      className="sync-input"
                      placeholder="输入自定义口令（至少 4 位）或点击随机生成"
                      value={draftCode}
                      onChange={(e) => setDraftCode(e.target.value)}
                      autoComplete="off"
                    />
                    <button
                      type="button"
                      className="sync-btn"
                      onClick={() => setDraftCode(generateSyncCode())}
                    >
                      <Sparkle size={16} weight="duotone" aria-hidden="true" />
                      <span>随机生成</span>
                    </button>
                  </div>
                  <div className="sync-actions-row">
                    <button type="submit" className="sync-btn is-primary">
                      <CloudCheck size={16} weight="duotone" aria-hidden="true" />
                      <span>连接同步</span>
                    </button>
                    <button
                      type="button"
                      className="sync-btn"
                      onClick={handleCopyFriendLink}
                    >
                      <ShareNetwork size={16} weight="duotone" aria-hidden="true" />
                      <span>分享纯净网址给朋友</span>
                    </button>
                  </div>
                </form>
              </>
            ) : (
              <>
                <div className="sync-code-box">
                  <span className="sync-code-value">
                    口令：{showCode ? syncCode : maskedCode}
                  </span>
                  <button
                    type="button"
                    className="sync-code-toggle"
                    onClick={() => setShowCode((prev) => !prev)}
                  >
                    {showCode ? '隐藏' : '显示'}
                  </button>
                </div>

                <div className="sync-actions-row">
                  <button
                    type="button"
                    className="sync-btn is-primary"
                    onClick={handleCopySyncLink}
                  >
                    <LinkSimple size={16} weight="bold" aria-hidden="true" />
                    <span>复制同步链接（发给自己）</span>
                  </button>

                  <button
                    type="button"
                    className="sync-btn"
                    onClick={handleCopyFriendLink}
                  >
                    <Copy size={16} weight="duotone" aria-hidden="true" />
                    <span>分享纯净网址（发给朋友）</span>
                  </button>

                  <button
                    type="button"
                    className="sync-btn"
                    onClick={() => void pullFromCloud(syncCode, false)}
                  >
                    <ArrowsClockwise size={16} aria-hidden="true" />
                    <span>立即刷新</span>
                  </button>

                  <button
                    type="button"
                    className="sync-btn is-danger"
                    onClick={handleDisconnectSync}
                  >
                    <SignOut size={16} weight="duotone" aria-hidden="true" />
                    <span>退出同步</span>
                  </button>
                </div>
              </>
            )}

            {syncNotice && (
              <p
                className={`sync-notice ${syncNotice.isError ? 'is-error' : ''}`}
                role="status"
              >
                {syncNotice.text}
              </p>
            )}
          </section>
        )}

        <div className="progress-panel" aria-label="任务完成进度">
          <div className="progress-meta">
            <span>
              {completedCount} / {tasks.length} 已完成
            </span>
            <span className="progress-percent">{progressPercent}%</span>
          </div>
          <div
            className="progress-track"
            role="progressbar"
            aria-valuenow={progressPercent}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="progress-fill"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>

        <form className="add-form" onSubmit={handleAddTask}>
          <div className="input-wrap">
            <label htmlFor="new-task-input" className="sr-only">
              添加新任务
            </label>
            <input
              id="new-task-input"
              type="text"
              className="task-input"
              placeholder="输入待办事项，按回车添加..."
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              autoComplete="off"
            />
          </div>
          <button type="submit" className="add-btn">
            <Plus size={18} weight="bold" aria-hidden="true" />
            <span>添加</span>
          </button>
        </form>

        <div className="toolbar">
          <div className="filter-group" role="tablist" aria-label="筛选任务">
            {(
              [
                ['all', '全部'],
                ['active', '未完成'],
                ['completed', '已完成'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                className={`filter-btn ${filter === key ? 'is-active' : ''}`}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {completedCount > 0 && (
            <button
              type="button"
              className="clear-btn"
              onClick={handleClearCompleted}
            >
              清除已完成
            </button>
          )}
        </div>

        {filteredTasks.length === 0 ? (
          <div className="empty-state" role="status">
            <div className="empty-icon" aria-hidden="true">
              <CheckCircle size={26} weight="duotone" />
            </div>
            <p className="empty-title">
              {filter === 'completed'
                ? '暂无已完成任务'
                : filter === 'active'
                  ? '暂无未完成任务'
                  : '任务列表为空'}
            </p>
            <p className="empty-desc">
              {filter === 'completed'
                ? '勾选任务完成后会显示在这里。'
                : '在上方输入框添加你的第一条任务吧。'}
            </p>
          </div>
        ) : (
          <ul className="task-list">
            {filteredTasks.map((task) => (
              <li
                key={task.id}
                className={`task-item ${task.completed ? 'is-completed' : ''}`}
              >
                <button
                  type="button"
                  className={`check-btn ${task.completed ? 'is-checked' : ''}`}
                  onClick={() => handleToggleTask(task.id)}
                  aria-pressed={task.completed}
                  aria-label={
                    task.completed
                      ? `取消完成“${task.title}”`
                      : `标记“${task.title}”为已完成`
                  }
                >
                  <Check size={18} weight="bold" aria-hidden="true" />
                </button>

                <span className="task-text">{task.title}</span>

                <button
                  type="button"
                  className="delete-btn"
                  onClick={() => handleDeleteTask(task.id)}
                  aria-label={`删除“${task.title}”`}
                >
                  <Trash size={18} weight="duotone" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}
