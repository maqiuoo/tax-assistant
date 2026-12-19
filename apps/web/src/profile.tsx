import { useTranslation } from 'react-i18next'
import { Plus, Trash2 } from 'lucide-react'
import {
  relativeKeys,
  restricted,
  type Data,
  type Catalog,
  type Profile,
  type Dependent,
} from './state'
import { Field } from './controls'

type Props = {
  catalog: Catalog
  data: Data
  save: (d: Data) => void
  consent: React.ReactNode
  target: string
}
export function ProfileForm({ catalog, data, save, consent, target }: Props) {
  const { t } = useTranslation()
  const groups = [...new Set(Object.values(catalog.fields).map((q) => q.group))]
  const others = data.profile.dependents ?? []
  function saveOthers(dependents: Dependent[]) {
    const adding = dependents.length > others.length
    save({
      ...data,
      profile: { ...data.profile, relative: adding ? true : data.profile.relative, dependents },
      skipped: adding ? data.skipped.filter((k) => k !== 'relative') : data.skipped,
    })
  }
  function field(k: keyof Profile, index?: number) {
    const id = index === undefined ? k : 'dependents.' + index + '.' + k
    const q = catalog.fields[k]
    const value = index === undefined ? data.profile[k] : others[index][k as keyof Dependent]
    function submit(value: unknown) {
      if (index !== undefined) {
        saveOthers(others.map((r, i) => (index === i ? { ...r, [k]: value } : r)))
        return
      }
      const profile = { ...data.profile }
      if (value === null) delete profile[k]
      else Object.assign(profile, { [k]: value })
      save({ ...data, profile, skipped: data.skipped.filter((n) => n !== k) })
    }
    return (
      <div className="field" key={id} id={'field-' + id}>
        <span>{q.label}</span>
        {!data.consent && restricted.includes(k) ? (
          consent
        ) : (
          <Field key={id + String(value)} q={q} value={value} submit={submit} />
        )}
      </div>
    )
  }
  return groups.map((group, index) => (
    <details
      key={group}
      className="panel"
      open={
        index === 0 ||
        catalog.fields[target]?.group === group ||
        (group === 'family' && target.startsWith('dependents.'))
      }
    >
      <summary>{t(group)}</summary>
      {Object.entries(catalog.fields)
        .filter(([, q]) => q.group === group)
        .map(([key]) =>
          key === 'relation' ? (
            <div key={key}>
              <strong>{t('relative')} #1</strong>
              {field('relation')}
            </div>
          ) : key === 'exception' ? (
            <div key={key}>
              {field('exception')}
              {others.map((_, index) => (
                <div className="mt-5 border-t pt-4" key={index}>
                  <div className="line">
                    <strong>
                      {t('relative')} #{index + 2}
                    </strong>
                    <button
                      className="danger"
                      aria-label={t('removeRelative')}
                      onClick={() => {
                        if (confirm(t('sure'))) saveOthers(others.filter((_, i) => i !== index))
                      }}
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                  {relativeKeys.map((k) => field(k, index))}
                </div>
              ))}
              <button
                className="outline mt-5"
                disabled={others.length >= 20}
                onClick={() => saveOthers([...others, {}])}
              >
                <Plus />
                {t('addRelative')}
              </button>
            </div>
          ) : (
            field(key as keyof Profile)
          ),
        )}
    </details>
  ))
}
