import { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { useTranslation } from 'react-i18next'
import {
  Settings2,
  ChevronLeft,
  MessagesSquare,
  UserRound,
  LayoutGrid,
  ListChecks,
  Share,
  ShieldCheck,
  BookOpenCheck,
  LockKeyhole,
} from 'lucide-react'
import {
  configure,
  evaluate,
  initial,
  persist,
  ProfileConflict,
  load,
  unlock,
  restricted,
  type Catalog,
  type Page,
  type Local,
  type Data,
  type Profile,
  type Result,
} from './state'
import { Home, Language, Settings } from './controls'
import { Chat, type Exchange } from './chat'
import { Policies, Detail } from './policies'
import { ProfileForm } from './profile'
import './style.css'

configure()
const navigation = {
  chat: MessagesSquare,
  profile: UserRound,
  results: LayoutGrid,
  browse: BookOpenCheck,
  todo: ListChecks,
}

function App() {
  const { i18n, t } = useTranslation()
  const lang = i18n.language
  const [local, setLocal] = useState<Local>()
  const [blob, setBlob] = useState<Awaited<ReturnType<typeof load>>>()
  const [password, setPassword] = useState('')
  const [storageError, setStorageError] = useState<boolean | 'conflict'>(false)
  function handleStorageError(error: unknown) {
    setStorageError(error instanceof ProfileConflict ? 'conflict' : true)
  }
  const [path, setPath] = useState<Page[]>(['home'])
  const page = path[path.length - 1]
  const [detail, setDetail] = useState('')
  const [catalog, setCatalog] = useState<Catalog>()
  const [result, setResult] = useState<Result>()
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState(false)
  const [refresh, retry] = useState(0)
  const [online, setOnline] = useState(navigator.onLine)
  const [history, remember] = useState<Exchange[]>([])
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const version = useRef(0)
  const budget = useRef(3)
  const data = local?.data ?? initial

  function go(p: Page) {
    if (busy) return
    setDetail('')
    setTarget('')
    setPath((old) =>
      p === 'home' ? ['home'] : old.includes(p) ? old.slice(0, old.indexOf(p) + 1) : [...old, p],
    )
    window.scrollTo(0, 0)
  }
  function back() {
    if (detail) setDetail('')
    else setPath(path.slice(0, -1))
    window.scrollTo(0, 0)
  }
  function open(id: string) {
    setDetail(id)
    window.scrollTo(0, 0)
  }
  function update(next: Local, answer?: Result) {
    version.current++
    setLocal(next)
    setStorageError(false)
    void persist(next).catch(handleStorageError)
    if (answer) {
      setResult(answer)
      setError('')
    } else if (data.profile !== next.data.profile || data.skipped !== next.data.skipped)
      setResult(undefined)
  }
  function save(d: Data, answer?: Result) {
    update({ data: d, secret: local?.secret }, answer)
  }
  async function clear() {
    if (!confirm(t('clear') + ' · ' + t('sure'))) return
    try {
      await persist()
      localStorage.removeItem('locale')
      window.location.reload()
    } catch (error) {
      handleStorageError(error)
    }
  }
  useEffect(() => {
    load()
      .then((value) => {
        if (value && 'cipher' in value) setBlob(value)
        else setLocal({ data: value ?? initial })
      })
      .catch(() => setStorageError(true))
    function onNetwork() {
      setOnline(navigator.onLine)
      retry((n) => n + 1)
    }
    function keyboard() {
      const v = visualViewport
      document.documentElement.style.setProperty(
        '--keyboard',
        Math.max(0, window.innerHeight - (v?.height ?? window.innerHeight) - (v?.offsetTop ?? 0)) +
          'px',
      )
    }
    visualViewport?.addEventListener('resize', keyboard)
    visualViewport?.addEventListener('scroll', keyboard)
    window.addEventListener('online', onNetwork)
    window.addEventListener('offline', onNetwork)
    return () => {
      window.removeEventListener('online', onNetwork)
      window.removeEventListener('offline', onNetwork)
      visualViewport?.removeEventListener('resize', keyboard)
      visualViewport?.removeEventListener('scroll', keyboard)
    }
  }, [])
  useEffect(() => {
    let active = true
    setLoadError(false)
    setCatalog(undefined)
    const url = '/api/catalog?lang=' + lang
    fetch(url)
      .then(async (r) => {
        if (!r.ok) throw Error()
        // The first load can finish before Workbox takes control.
        if (navigator.serviceWorker && !navigator.serviceWorker.controller) {
          const copy = r.clone()
          void caches
            .open('hiyori-public')
            .then((cache) => cache.put(url, copy))
            .catch(() => {})
        }
        const c = await r.json()
        if (active) setCatalog(c)
      })
      .catch(() => {
        if (active) setLoadError(true)
      })
    return () => {
      active = false
    }
  }, [lang, refresh])
  useEffect(() => {
    if (!local || !['chat', 'profile', 'results'].includes(page) || !online || result) return
    const id = ++version.current
    setError('')
    const timer = setTimeout(
      () =>
        evaluate(data)
          .then((r) => {
            if (id === version.current) setResult(r)
          })
          .catch((e) => {
            if (id === version.current) setError(e.message === 'invalid' ? 'invalid' : 'error')
          }),
      100,
    )
    return () => {
      clearTimeout(timer)
      version.current++
    }
  }, [page, local, result, refresh, online])
  useEffect(() => {
    if (target && page === 'profile' && catalog) {
      const el = document.getElementById('field-' + target)
      el?.closest('details')?.setAttribute('open', '')
      el?.scrollIntoView({ block: 'center' })
    }
  }, [target, page, catalog])
  if (storageError === 'conflict')
    return (
      <main className="narrow">
        <div className="panel stack">
          <p role="alert">{t('profileConflict')}</p>
          <button className="primary" onClick={() => window.location.reload()}>
            {t('reload')}
          </button>
        </div>
      </main>
    )
  if (!local)
    return (
      <main className="narrow">
        {blob && 'cipher' in blob && (
          <div className="panel stack">
            <h2>
              <LockKeyhole /> {t('unlock')}
            </h2>
            <input
              type="password"
              autoComplete="current-password"
              placeholder={t('password')}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              className="primary"
              onClick={async () => {
                try {
                  setLocal(await unlock(blob, password))
                  setPassword('')
                  setBlob(undefined)
                  setStorageError(false)
                } catch {
                  setStorageError(true)
                }
              }}
            >
              {t('unlock')}
            </button>
            <button onClick={clear}>{t('clear')}</button>
          </div>
        )}
        {storageError && <p role="alert">{t('storageError')}</p>}
      </main>
    )
  const consent = (
    <label className="consent">
      <input
        type="checkbox"
        checked={data.consent}
        onChange={(e) => {
          const profile = { ...data.profile }
          if (!e.target.checked) {
            restricted.forEach((k) => delete profile[k as keyof Profile])
            profile.dependents = profile.dependents?.map(({ exception, ...rest }) => rest)
            remember([])
          }
          save({ ...data, profile, consent: e.target.checked })
        }}
      />
      {t('consent')}
    </label>
  )
  const policy = catalog?.policies.find((p) => p.id === detail)
  const isHome = page === 'home'
  const showNav = page in navigation
  const props = { page, data, result, go, open, save }
  return (
    <>
      <header>
        <div className="wrap bar">
          <button disabled={busy} className="logo" onClick={() => go('home')}>
            <img src="/mark.png" width="42" alt="" />
            Hiyori <span lang="ja">日和</span>
          </button>
          <fieldset disabled={busy} className="flex items-center gap-3">
            <Language />
            <button className="icon" aria-label={t('settings')} onClick={() => go('settings')}>
              <Settings2 size={21} />
            </button>
          </fieldset>
        </div>
      </header>
      <main className={isHome ? 'wrap' : 'narrow'}>
        {storageError && <p role="alert">{t('storageError')}</p>}
        {!online && <p className="notice">{t('offline')}</p>}
        {!isHome && (
          <div className="titleBar">
            <button disabled={busy} aria-label={t('back')} className="icon" onClick={back}>
              <ChevronLeft />
            </button>
            <h1>{t(page)}</h1>
          </div>
        )}
        {!isHome && (loadError || error) && (
          <p role="alert">
            {t(error || 'error')}{' '}
            <button
              className="link"
              onClick={() => {
                setResult(undefined)
                retry((n) => n + 1)
              }}
            >
              {t('retry')}
            </button>
          </p>
        )}
        {isHome ? (
          <Home go={go} started={data.started} />
        ) : page === 'settings' ? (
          <Settings
            local={local}
            update={(l) => {
              remember([])
              update(l)
            }}
            catalog={catalog}
            clear={clear}
            go={go}
            consent={consent}
          />
        ) : page === 'privacy' ? (
          <div className="panel stack">
            <ShieldCheck size={32} />
            <p>{t('policy')}</p>
            <p>{t('retention')}</p>
            <p>{t('aiNote')}</p>
            {import.meta.env.VITE_PUBLIC_CONTACT && (
              <p>
                <strong>{t('operator')}</strong> {import.meta.env.VITE_PUBLIC_CONTACT}
              </p>
            )}
            <hr />
            <p>{t('notice')}</p>
            <small>{t('translated')}</small>
          </div>
        ) : page === 'install' ? (
          <div className="panel stack">
            <Share size={32} />
            <p>{t('installBody')}</p>
            <button className="outline" onClick={() => go('settings')}>
              {t('settings')}
            </button>
          </div>
        ) : catalog ? (
          <>
            {policy ? (
              <Detail
                p={policy}
                data={data}
                result={result}
                catalog={catalog}
                save={save}
                edit={(k) => {
                  go('profile')
                  setTarget(k)
                }}
              />
            ) : page === 'chat' ? (
              <Chat
                data={data}
                catalog={catalog}
                result={result}
                save={save}
                history={history}
                remember={remember}
                view={() => go('results')}
                open={open}
                consent={consent}
                budget={budget}
                disabled={setBusy}
              />
            ) : page === 'profile' ? (
              <div className="stack">
                <small>{t('tip')} · 2026</small>
                {consent}
                <ProfileForm
                  catalog={catalog}
                  data={data}
                  save={save}
                  consent={consent}
                  target={target}
                />
                <button className="primary" onClick={() => go('results')}>
                  {t('view')}{' '}
                  {result && ' · ' + result.verdicts.filter((v) => v.status === 'yes').length}
                </button>
              </div>
            ) : (
              <Policies {...props} catalog={catalog} />
            )}
          </>
        ) : (
          !loadError && <progress />
        )}
        {showNav && !policy && page !== 'results' && (
          <small className="fineprint">{t('notice')}</small>
        )}
      </main>
      {showNav && (
        <nav>
          {Object.entries(navigation).map(([k, Icon]) => (
            <button
              disabled={busy}
              key={k}
              aria-current={k === page ? 'page' : undefined}
              onClick={() => go(k as Page)}
            >
              <Icon size={21} />
              {t(k)}
            </button>
          ))}
        </nav>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
