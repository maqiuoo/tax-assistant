import { useState, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Globe2,
  ChevronDown,
  ChevronRight,
  ArrowRight,
  ArrowUpRight,
  ShieldCheck,
  BookOpenCheck,
  ListChecks,
  Share,
  FileCheck2,
  LockKeyhole,
  Trash2,
  Download,
  Upload,
  Check,
} from 'lucide-react'
import {
  languages,
  backup,
  restore,
  derive,
  parseValue,
  option,
  type Question,
  type Page,
  type Data,
  type Local,
  type Catalog,
} from './state'

export function Language() {
  const { t, i18n } = useTranslation()
  return (
    <label className="language">
      <Globe2 size={18} />
      <select
        aria-label={t('language')}
        value={i18n.language}
        onChange={(e) => {
          localStorage.setItem('locale', e.target.value)
          document.documentElement.lang = e.target.value
          void i18n.changeLanguage(e.target.value)
        }}
      >
        {Object.entries(languages).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
      <ChevronDown size={16} />
    </label>
  )
}

export function Home({ go, started }: { go: (p: Page) => void; started: boolean }) {
  const { t } = useTranslation()
  return (
    <div className="welcome">
      <section className="hero">
        <div className="art">
          <img src="/fuji.webp" alt="" />
        </div>
        <div className="copy">
          <p className="eyebrow">
            <span />
            {t('tag')}
          </p>
          <h1>
            {t('hero')}
            <br />
            <em>{t('accent')}</em>
          </h1>
          <p className="intro">{t('intro')}</p>
          <div className="actions">
            <button className="primary" onClick={() => go('chat')}>
              {t(started ? 'next' : 'start')}
              <ArrowRight size={20} />
            </button>
            <button className="outline" onClick={() => go('browse')}>
              <BookOpenCheck size={19} />
              {t('browse')}
            </button>
          </div>
        </div>
      </section>
      <div className="features">
        {(
          [
            { icon: ShieldCheck, key: 'private', page: 'privacy' },
            { icon: FileCheck2, key: 'source', page: 'browse' },
            { icon: ListChecks, key: 'todo', page: 'todo' },
          ] as const
        ).map(({ icon: Icon, key, page }) => (
          <button key={key} onClick={() => go(page)}>
            <span className={'stamp ' + key}>
              <Icon strokeWidth={1.75} size={25} />
            </span>
            <span>
              <strong>{t(key)}</strong>
              <small>{t(key + 'Sub')}</small>
            </span>
          </button>
        ))}
      </div>
      <footer>
        <button onClick={() => go('install')}>
          <Share size={16} />
          {t('install')}
          <ChevronRight size={14} />
        </button>
        <button onClick={() => go('privacy')}>
          {t('privacy')}
          <ArrowUpRight size={15} />
        </button>
      </footer>
      <p className="fineprint">{t('notice')}</p>
    </div>
  )
}

export function Field({
  q,
  value,
  submit,
  inline = false,
}: {
  q: Question
  value: unknown
  submit: (value: unknown) => void
  inline?: boolean
}) {
  const { t } = useTranslation()
  const [raw, setRaw] = useState(option(value))
  const [warning, setWarning] = useState('')
  function save() {
    try {
      const parsed = parseValue(raw, q.type)
      if (inline && parsed === null) return
      if (typeof parsed === 'number' && q.maximum != null && parsed > q.maximum)
        throw Error('invalid')
      setWarning('')
      submit(parsed)
    } catch (e) {
      setWarning((e as Error).message)
    }
  }
  if (q.options && Object.keys(q.options).length) {
    if (inline)
      return (
        <div className="choices">
          {Object.entries(q.options).map(([k, v]) => (
            <button className="outline" key={k} onClick={() => submit(parseValue(k, q.type))}>
              {v}
            </button>
          ))}
        </div>
      )
    return (
      <select
        value={option(value)}
        aria-label={q.label}
        onChange={(e) => submit(parseValue(e.target.value, q.type))}
      >
        <option value="">—</option>
        {Object.entries(q.options).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    )
  }
  return (
    <div>
      {q.type === 'yen' && inline && <small>{t('hint')}</small>}
      <div className="flex gap-2">
        <input
          aria-label={q.label}
          maxLength={40}
          inputMode={q.type === 'number' ? 'numeric' : 'text'}
          placeholder={
            q.type === 'yen' ? t('yen') : q.type === 'month' ? 'YYYY-MM / 令和6年4月' : '—'
          }
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          onBlur={() => {
            if (!inline && raw !== option(value)) save()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
              if (inline) save()
              else e.currentTarget.blur()
            }
          }}
        />
        {inline && (
          <button className="primary" disabled={!raw} onClick={save}>
            {t('next')}
          </button>
        )}
      </div>
      {warning && <small role="alert">{t(warning)}</small>}
    </div>
  )
}

export function Settings({
  local,
  update,
  catalog,
  clear,
  go,
  consent,
}: {
  local: Local
  update: (l: Local) => void
  catalog?: Catalog
  clear: () => void
  go: (p: Page) => void
  consent: React.ReactNode
}) {
  const { t } = useTranslation()
  const { data, secret } = local
  const file = useRef<HTMLInputElement>(null)
  const [pass, setPass] = useState('')
  const [note, setNote] = useState('')
  return (
    <div className="stack">
      <div className="panel">
        <div className="line">
          <strong>{t('language')}</strong>
          <Language />
        </div>
        <button className="line" onClick={() => go('install')}>
          <Share />
          {t('install')}
          <ChevronRight />
        </button>
        <button className="line" onClick={() => go('privacy')}>
          <ShieldCheck />
          {t('privacy')}
          <ChevronRight />
        </button>
      </div>
      <div className="panel stack">
        <label>
          <input
            type="checkbox"
            checked={data.ai}
            onChange={(e) => update({ ...local, data: { ...data, ai: e.target.checked } })}
          />
          {t('ai')}
        </label>
        <small>{t('aiNote')}</small>
        {consent}
      </div>
      <div className="panel stack">
        <h3>
          <LockKeyhole />
          {t('encrypt')}
        </h3>
        {!secret && (
          <input
            type="password"
            value={pass}
            placeholder={t('password')}
            onChange={(e) => setPass(e.target.value)}
          />
        )}
        <button
          className="outline"
          disabled={!secret && pass.length < 8}
          onClick={async () => {
            try {
              update({ data, secret: secret ? undefined : await derive(pass) })
              setPass('')
            } catch {
              setNote('storageError')
            }
          }}
        >
          {secret ? t('disable') : t('encrypt')}
        </button>
      </div>
      <div className="panel stack">
        <small>{t('backup')}</small>
        <div className="actions">
          <button
            className="outline"
            onClick={() => {
              if (confirm(t('backup'))) backup(data)
            }}
          >
            <Download />
            {t('export')}
          </button>
          <button disabled={!catalog} className="outline" onClick={() => file.current?.click()}>
            <Upload />
            {t('import')}
          </button>
        </div>
        <input
          type="file"
          hidden
          accept=".json,application/json"
          ref={file}
          onChange={async (e) => {
            const f = e.currentTarget.files?.[0]
            e.target.value = ''
            if (f && catalog && confirm(t('backup'))) {
              try {
                const restored = await restore(f, catalog, data.consent)
                update({ secret, data: restored })
                setNote('saved')
              } catch (err) {
                setNote((err as Error).message === 'consent' ? 'consent' : 'invalid')
              }
            }
          }}
        />
        {note && (
          <p role="status">
            {note === 'saved' && <Check />}
            {t(note)}
          </p>
        )}
        <button className="danger" onClick={clear}>
          <Trash2 />
          {t('clear')}
        </button>
      </div>
    </div>
  )
}
