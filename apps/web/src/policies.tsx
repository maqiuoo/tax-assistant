import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  CalendarDays,
  Search,
  Plus,
  X,
  FileText,
  MapPin,
} from 'lucide-react'
import {
  display,
  type Catalog,
  type Data,
  type Page,
  type Policy,
  type Result,
  type Verdict,
} from './state'
const statuses = ['yes', 'unknown', 'no'] as const
function missingLabel(k: string, catalog: Catalog) {
  const [, index, key] = k.split('.')
  return key
    ? '#' + (Number(index) + 2) + ' · ' + catalog.fields[key].label
    : catalog.fields[k].label
}
type Props = {
  page: Page
  catalog: Catalog
  result?: Result
  data: Data
  save: (d: Data) => void
  go: (p: Page) => void
  open: (id: string) => void
}
export function Source({ p }: { p: Policy }) {
  const { t } = useTranslation()
  return (
    <small className="sourceLine">
      <a href={p.sources[0].url} target="_blank" rel="noreferrer">
        {new URL(p.sources[0].url).hostname.replace('www.', '')}
        <ArrowUpRight size={13} />
      </a>{' '}
      · {p.sources[0].fetched} {p.stale && t('stale')}
    </small>
  )
}
function Reason({ v, catalog }: { v: Verdict; catalog: Catalog }) {
  const { i18n } = useTranslation()
  const reasons =
    v.status === 'no' ? v.reasons.filter((r) => !r.passed) : v.reasons.filter((r) => r.passed)
  return (
    <>
      {reasons.map(({ code, params, passed }, i) => {
        const q = catalog.fields[code]
        return (
          <div className="reason" key={code + i}>
            {passed ? <Check size={17} /> : <X size={17} />}
            <span>
              {params.person ? '#' + params.person + ' · ' : ''}
              {q.label} <b>{display(q, params.value, i18n.language)}</b>{' '}
              {(!passed || typeof params.value === 'number') && (
                <>
                  （{String(params.op)} {display(q, params.expected, i18n.language)}）
                </>
              )}
            </span>
          </div>
        )
      })}
    </>
  )
}
export function Policies({ catalog, result, data, page, open, save, go }: Props) {
  const { t, i18n } = useTranslation()
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const [status, setStatus] = useState<Verdict['status']>(
    result?.verdicts.some((v) => v.status === 'yes') ? 'yes' : 'unknown',
  )
  const isTodo = page === 'todo',
    results = page === 'results'
  const entries = catalog.policies.filter((p) =>
    isTodo
      ? Object.hasOwn(data.tasks, p.id)
      : results
        ? result?.verdicts.some((v) => v.rule_id === p.id && v.status === status)
        : (category === 'all' || category === p.category) &&
          p.name.toLowerCase().includes(search.trim().toLowerCase()),
  )
  return (
    <>
      {page === 'browse' && (
        <>
          <div className="search">
            <Search />
            <input
              placeholder={t('search')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="chips">
            {['all', ...new Set(catalog.policies.map((p) => p.category))].map((k) => (
              <button
                className={category === k ? 'active' : ''}
                key={k}
                onClick={() => setCategory(k)}
              >
                {t(k)}
              </button>
            ))}
          </div>
        </>
      )}
      {results && (
        <>
          <div className="tabs">
            {statuses.map((k) => (
              <button
                key={k}
                className={status === k ? 'active ' + k : k}
                onClick={() => setStatus(k)}
              >
                {t(k)}{' '}
                <strong>{result?.verdicts.filter((v) => v.status === k).length ?? '–'}</strong>
              </button>
            ))}
          </div>
          <small>{t('notice')}</small>
        </>
      )}
      {isTodo && entries.length > 0 && (
        <div className="line">
          <progress max={entries.length} value={Object.values(data.tasks).filter(Boolean).length} />
          <b>
            {Object.values(data.tasks).filter(Boolean).length} / {entries.length}
          </b>
        </div>
      )}
      <div className="stack list">
        {entries.map((p) => {
          const v = result?.verdicts.find((x) => x.rule_id === p.id)
          const done = data.tasks[p.id]
          return (
            <article key={p.id} className={'panel item ' + (done && isTodo ? 'checked' : '')}>
              {isTodo && (
                <input
                  aria-label={p.name}
                  type="checkbox"
                  checked={done}
                  onChange={() => save({ ...data, tasks: { ...data.tasks, [p.id]: !done } })}
                />
              )}
              <div className="grow min-w-0">
                <button onClick={() => open(p.id)} className="entry">
                  <span>
                    <small>
                      {t(p.category)} · {p.year} {i18n.language === 'ja' ? '令和8年' : ''}
                    </small>
                    <h3>{p.name}</h3>
                    {isTodo ? (
                      <>
                        <p>{p.steps}</p>
                        <p className="date">
                          <CalendarDays size={16} />
                          {p.deadline}
                        </p>
                      </>
                    ) : (
                      <p>{p.summary}</p>
                    )}
                    {v && results && v.status === 'unknown' && (
                      <div className="missing">
                        {t('missing')} · {missingLabel(v.missing[0], catalog)}
                        {v.missing.length > 1 ? ' +' + (v.missing.length - 1) : ''}
                      </div>
                    )}
                    {v && results && v.status === 'no' && <Reason v={v} catalog={catalog} />}
                  </span>
                  <ChevronRight size={20} />
                </button>
                <Source p={p} />
              </div>
            </article>
          )
        })}
        {!entries.length && (
          <div className="panel empty">
            <FileText />
            <h3>{t('empty')}</h3>
            <button
              className="outline"
              onClick={() => go(isTodo ? 'browse' : results ? 'profile' : 'chat')}
            >
              {t(isTodo ? 'browse' : results ? 'profile' : 'chat')}
            </button>
          </div>
        )}
      </div>
      <small>{t('translated')}</small>
    </>
  )
}

export function Detail({
  p,
  catalog,
  result,
  data,
  save,
  edit,
}: Omit<Props, 'go' | 'page' | 'open'> & { p: Policy; edit: (k: string) => void }) {
  const { t } = useTranslation()
  const v = result?.verdicts.find((v) => v.rule_id === p.id)
  const added = Object.hasOwn(data.tasks, p.id)
  return (
    <div className="stack">
      <div className="panel stack">
        <div className="line">
          <small>{p.year} · 令和8年</small>
          {v && <b className={v.status}>{t(v.status)}</b>}
        </div>
        <h2>{p.name}</h2>
        <p>{p.summary}</p>
        <Source p={p} />
        {v && !!v.reasons.length && (
          <>
            <h3>{t('why')}</h3>
            <Reason v={v} catalog={catalog} />
          </>
        )}
        {v && v.missing.length > 0 && (
          <div>
            <h3>{t('missing')}</h3>
            {v.missing.map((k) => (
              <button key={k} className="line" onClick={() => edit(k)}>
                {missingLabel(k, catalog)}
                <ChevronRight size={18} />
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="panel stack">
        <h3>
          <MapPin />
          {t('steps')}
        </h3>
        <p>{p.steps}</p>
        <h3>
          <CalendarDays />
          {t('deadline')}
        </h3>
        <p>{p.deadline}</p>
        {p.category === 'tax' && (
          <a href="https://www.keisan.nta.go.jp/" target="_blank" rel="noreferrer">
            {t('filing')}
            <ArrowUpRight />
          </a>
        )}
        <a href="https://www.soumu.go.jp/denshijiti/code.html" target="_blank" rel="noreferrer">
          {t('local')}
          <ArrowUpRight />
        </a>
      </div>
      <div className="panel stack">
        <h3>{t('official')}</h3>
        {p.sources.map((s) => (
          <a href={s.url} target="_blank" rel="noreferrer" key={s.id}>
            {s.id} · {s.fetched}
            <ArrowUpRight size={16} />
          </a>
        ))}
        <small>
          {t('translated')} · {t('notice')}
        </small>
      </div>
      <button
        className={'stickyAction ' + (added ? 'outline' : 'primary')}
        onClick={() => {
          const tasks = { ...data.tasks }
          if (added) delete tasks[p.id]
          else tasks[p.id] = false
          save({ ...data, tasks })
        }}
      >
        {added ? <Check /> : <Plus />}
        {t(added ? 'remove' : 'add')}
      </button>
    </div>
  )
}
