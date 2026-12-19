import { useTranslation } from 'react-i18next'
import { useEffect, useRef, useState } from 'react'
import { ArrowUp, ArrowRight, ChevronRight, MessageCircle } from 'lucide-react'
import {
  chat,
  sensitive,
  restricted,
  display,
  type Data,
  type Result,
  type Catalog,
  type Lang,
  type Profile,
} from './state'
import { Field } from './controls'
import { Source } from './policies'

type Exchange = { question?: string; answer: string; reply: string; focus?: string }
type Args = {
  data: Data
  catalog: Catalog
  result?: Result
  save: (data: Data, r: Result) => void
  open: (k: string) => void
  view: () => void
  consent: React.ReactNode
  history: Exchange[]
  remember: (h: Exchange[]) => void
  budget: React.MutableRefObject<number>
  disabled: (b: boolean) => void
}
export function Chat({
  data,
  catalog,
  result,
  save,
  open,
  view,
  consent,
  history,
  remember,
  budget,
  disabled,
}: Args) {
  const { t, i18n } = useTranslation()
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [draft, setDraft] = useState('')
  const [suggestion, setSuggestion] = useState<Profile>()
  const composing = useRef(false)
  const bottom = useRef<HTMLDivElement>(null)
  const field = result?.questions[0]
  const q = field ? catalog.fields[field] : null
  const guarded = !!field && restricted.includes(field) && !data.consent
  useEffect(() => {
    if (history.length) bottom.current?.scrollIntoView({ block: 'end' })
  }, [history, field, suggestion])
  async function answer(patch: Profile = {}, message = '', skip = false) {
    if (pending || sensitive(message)) {
      setError('idWarning')
      return
    }
    setError('')
    setDraft('')
    setPending(true)
    disabled(true)
    const skipped =
      skip && field
        ? [...new Set([...data.skipped, field])]
        : data.skipped.filter((k) => !(k in patch))
    try {
      const turn = await chat(
        {
          profile: data.profile,
          lang: i18n.language as Lang,
          patch,
          message,
          skipped,
          field: guarded ? undefined : field,
          ai: data.ai,
          budget: budget.current,
        },
        setDraft,
      )
      budget.current -= turn.calls
      const response = skip
        ? t('skip')
        : message ||
          Object.entries(patch)
            .map(([k, v]) => display(catalog.fields[k], v, i18n.language))
            .join(' · ')
      remember([
        ...history,
        {
          question: message
            ? undefined
            : suggestion
              ? Object.keys(patch)
                  .map((k) => catalog.fields[k].label)
                  .join(' · ')
              : q?.label,
          answer: response,
          reply: message ? turn.text : '',
          focus: turn.focus ?? undefined,
        },
      ])
      setSuggestion(turn.suggestion ?? undefined)
      setInput('')
      save({ ...data, profile: turn.profile, skipped, started: true }, turn)
    } catch (e) {
      setError((e as Error).message === 'invalid' ? 'invalid' : 'error')
    } finally {
      setPending(false)
      disabled(false)
    }
  }
  const progress = Object.keys(catalog.fields)
    .slice(0, 5)
    .filter((k) => data.profile[k as keyof Profile] != null || data.skipped.includes(k)).length
  return (
    <div className="conversation">
      <div className="line">
        <span className="flex items-center gap-2">
          <MessageCircle size={18} /> Hiyori
        </span>
        <button className="link" onClick={view}>
          {t('view')}
          <ArrowRight size={16} />
        </button>
      </div>
      {progress < 5 && <progress value={progress} max={5} />}
      <div className="introChat">
        <img src="/mark.png" alt="" />
        <span>
          <h3>{t('hello')}</h3>
          <small>{t('tip')}</small>
        </span>
      </div>
      {history.map((exchange, i) => (
        <div className="exchange" key={i}>
          {exchange.question && <div>{exchange.question}</div>}
          <div className="bubble">{exchange.answer}</div>
          {exchange.reply && (
            <div className="response">
              {exchange.reply}
              {catalog.policies
                .filter((p) => p.id === exchange.focus)
                .map((p) => (
                  <div key={p.id}>
                    <Source p={p} />
                    <button className="link" onClick={() => open(p.id)}>
                      {t('steps')}
                      <ChevronRight size={16} />
                    </button>
                  </div>
                ))}
            </div>
          )}
        </div>
      ))}
      {pending ? (
        <p aria-live="polite">{draft || '…'}</p>
      ) : suggestion ? (
        <div className="panel stack">
          {Object.entries(suggestion).map(([k, v]) => (
            <p key={k}>
              {catalog.fields[k].label} · {display(catalog.fields[k], v, i18n.language)}
            </p>
          ))}
          <div className="actions">
            <button className="primary" onClick={() => answer(suggestion)}>
              {t('confirm')}
            </button>
            <button onClick={() => setSuggestion(undefined)}>{t('cancel')}</button>
          </div>
        </div>
      ) : field && q ? (
        <div className="panel stack">
          <h2>{q.label}</h2>
          {guarded ? (
            consent
          ) : (
            <Field key={field} inline q={q} value={null} submit={(v) => answer({ [field]: v })} />
          )}
          <button className="skip" onClick={() => answer({}, '', true)}>
            {t('skip')}
            <ChevronRight size={16} />
          </button>
        </div>
      ) : (
        result && (
          <div className="panel stack">
            <strong>{t('done')}</strong>
            <button className="primary" onClick={view}>
              {t('view')}
            </button>
          </div>
        )
      )}
      {error && <p role="alert">{t(error)}</p>}
      <div ref={bottom} className="bottom" />
      <div className="composer">
        <input
          placeholder={t('prompt')}
          maxLength={500}
          disabled={pending || !!suggestion}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onCompositionStart={() => (composing.current = true)}
          onCompositionEnd={() => (composing.current = false)}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !composing.current &&
              !e.nativeEvent.isComposing &&
              e.keyCode !== 229 &&
              input.trim()
            )
              void answer({}, input.trim())
          }}
        />
        <button
          className="primary"
          disabled={pending || !!suggestion || !input.trim()}
          aria-label={t('send')}
          onClick={() => answer({}, input.trim())}
        >
          <ArrowUp />
        </button>
      </div>
    </div>
  )
}
export type { Exchange }
