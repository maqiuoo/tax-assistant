import { get, update } from 'idb-keyval'
import type { components } from './api'
import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import zh from './i18n/zh-Hans.json'
import ja from './i18n/ja.json'
import ko from './i18n/ko.json'
import en from './i18n/en.json'

export const languages = { 'zh-Hans': '简体中文', ja: '日本語', ko: '한국어', en: 'English' }
export type Lang = keyof typeof languages
type API = components['schemas']
export type Profile = API['Profile']
export type Dependent = API['Dependent']
export const relativeKeys = [
  'relation',
  'rel_age',
  'rel_country',
  'rel_income',
  'rel_business',
  'remit',
  'exception',
] as const
export type Result = API['Result']
export type Turn = API['Turn']
export type Catalog = API['Catalog']
export type Policy = API['Policy']
export type Question = API['Question']
export type Verdict = API['Verdict']
export type Page =
  'home' | 'chat' | 'results' | 'profile' | 'browse' | 'todo' | 'settings' | 'privacy' | 'install'
export type Data = {
  profile: Profile
  skipped: string[]
  tasks: Record<string, boolean>
  consent: boolean
  ai: boolean
  started: boolean
}
export const initial: Data = {
  profile: {},
  skipped: [],
  tasks: {},
  consent: false,
  ai: false,
  started: false,
}
export const restricted = ['exception', 'delivery', 'birth_insured', 'birth_window', 'entitled']
export function preferred(code: string): Lang {
  return (Object.keys(languages) as Lang[]).find((k) => code.startsWith(k.slice(0, 2))) ?? 'zh-Hans'
}
export function configure() {
  const lang = preferred(localStorage.getItem('locale') || navigator.language)
  document.documentElement.lang = lang
  void i18n
    .use(initReactI18next)
    .init({
      lng: lang,
      resources: {
        'zh-Hans': { translation: zh },
        ja: { translation: ja },
        en: { translation: en },
        ko: { translation: ko },
      },
      fallbackLng: ['en', 'ja'],
      interpolation: { escapeValue: false },
    })
}

const dbKey = 'hiyori-v1'
type Secret = { key: CryptoKey; salt: Uint8Array<ArrayBuffer> }
type Encrypted = { salt: Uint8Array<ArrayBuffer>; iv: Uint8Array<ArrayBuffer>; cipher: ArrayBuffer }
export type Local = { data: Data; secret?: Secret }
type Stored = Data | Encrypted | undefined
let pending = Promise.resolve<Stored>(undefined)
export function load() {
  pending = get<Stored>(dbKey)
  return pending
}
const encoder = new TextEncoder()
export async function derive(
  pass: string,
  salt: Uint8Array<ArrayBuffer> = crypto.getRandomValues(new Uint8Array(16)),
): Promise<Secret> {
  const material = await crypto.subtle.importKey('raw', encoder.encode(pass), 'PBKDF2', false, [
    'deriveKey',
  ])
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
  return { key, salt }
}
export async function unlock(blob: Encrypted, pass: string): Promise<Local> {
  const secret = await derive(pass, blob.salt)
  const bytes = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: blob.iv },
    secret.key,
    blob.cipher,
  )
  return { secret, data: JSON.parse(new TextDecoder().decode(bytes)) }
}
async function encode(value?: Local): Promise<Stored> {
  if (!value?.secret) return value?.data
  const { secret, data } = value
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    secret.key,
    encoder.encode(JSON.stringify(data)),
  )
  return { iv, salt: secret.salt, cipher }
}

export class ProfileConflict extends Error {}

export function persist(value?: Local) {
  const previous = pending
  const write = previous.then(async (expected) => {
    const next = await encode(value)
    // Compare and write inside a single IndexedDB transaction. Encrypted saves
    // have a fresh IV each time, so no decryption is needed for the comparison.
    await update<Stored>(dbKey, (current) => {
      if (JSON.stringify(current) !== JSON.stringify(expected)) throw new ProfileConflict()
      return next
    })
    return next
  })
  pending = write.catch(() => previous)
  return write
}

export function sensitive(input: string) {
  return /[a-z]{2}\d{8}[a-z]{2}|\d{12}/i.test(input.normalize('NFKC').replace(/[-\sー]/g, ''))
}
export function parseValue(raw: string, type: string) {
  const s = raw.normalize('NFKC').trim()
  if (sensitive(s)) throw Error('idWarning')
  if (!s) return null
  if (type === 'month') {
    const parts = s.match(/^(?:(令和|平成|昭和|R|H|S))?(\d{1,4}|元)[-年/.](\d\d?)月?$/i)
    if (!parts) throw Error('invalid')
    const offsets: Record<string, number> = {
      令和: 2018,
      平成: 1988,
      昭和: 1925,
      R: 2018,
      H: 1988,
      S: 1925,
    }
    const year =
      (offsets[parts[1]?.toUpperCase()] ?? 0) + (parts[2] === '元' ? 1 : Number(parts[2]))
    const month = Number(parts[3])
    if (year < 1900 || year > 2099 || month < 1 || month > 12) throw Error('invalid')
    return year + '-' + String(month).padStart(2, '0')
  }
  if (type === 'number' || type === 'yen') {
    const m = s
      .toLowerCase()
      .match(
        /^[¥￥]?\s*(\d+|\d{1,3}(?:,\d{3})+)(\.\d+)?\s*(万|만|千|million|m)?\s*(?:日元|円|엔|yen|jpy)?$/,
      )
    if (!m) throw Error('invalid')
    const power: Record<string, number> = { 万: 4, 만: 4, 千: 3, million: 6, m: 6 }
    const places = power[m[3]] ?? 0
    const digits = (m[2] ?? '').slice(1).replace(/0+$/, '')
    if (digits.length > places || (type === 'number' && places)) throw Error('invalid')
    const value = Number(m[1].replaceAll(',', '') + digits.padEnd(places, '0'))
    if (value > 99999999999) throw Error('invalid')
    return value
  }
  if (type === 'bool') return s === 'yes'
  return s
}
export function option(v: unknown) {
  return v == null ? '' : typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v)
}
export function display(q: Question, v: unknown, lang: string) {
  if (typeof v === 'number' && q.type === 'yen')
    return new Intl.NumberFormat(lang, {
      style: 'currency',
      currency: 'JPY',
      maximumFractionDigits: 0,
    }).format(v)
  return q.options[option(v)] ?? option(v)
}
export async function post(path: string, body: object) {
  const res = await fetch('/api/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  })
  if (!res.ok) throw Error(res.status === 422 ? 'invalid' : 'error')
  return res
}
export async function evaluate(data: Data): Promise<Result> {
  return (await post('evaluate', { profile: data.profile, skipped: data.skipped })).json()
}
export async function chat(body: object, onText: (s: string) => void): Promise<Turn> {
  const res = await post('chat', body)
  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  let buffer = '',
    message = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const blocks = buffer.split('\n\n')
    buffer = blocks.pop()!
    for (const block of blocks) {
      const [event, raw] = block.split('\ndata: ')
      if (event === 'event: result') return JSON.parse(raw)
      if (event === 'event: text') {
        message += JSON.parse(raw)
        onText(message)
      }
    }
  }
  throw Error('error')
}

export function backup(data: Data) {
  const a = document.createElement('a')
  a.download = 'hiyori.json'
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify({ version: 1, ...data })], { type: 'application/json' }),
  )
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
function validateProfile(input: unknown, catalog: Catalog, consent: boolean, nested = false) {
  if (!input || Array.isArray(input) || typeof input !== 'object') throw Error('invalid')
  for (const [key, v] of Object.entries(input)) {
    if (key === 'dependents' && !nested) {
      if (v == null) continue
      if (!Array.isArray(v) || v.length > 20) throw Error('invalid')
      for (const relative of v) validateProfile(relative, catalog, consent, true)
      continue
    }
    if (!Object.hasOwn(catalog.fields, key) || (nested && !relativeKeys.some((k) => k === key)))
      throw Error('invalid')
    if (v == null) continue
    if (!consent && restricted.includes(key)) throw Error('consent')
    const q = catalog.fields[key]
    if (q.type === 'select') {
      if (typeof v !== 'string' || !Object.hasOwn(q.options, v)) throw Error('invalid')
    } else if (q.type === 'bool') {
      if (typeof v !== 'boolean') throw Error('invalid')
    } else if (q.type === 'number' || q.type === 'yen') {
      if (
        typeof v !== 'number' ||
        !Number.isSafeInteger(v) ||
        v < 0 ||
        (q.maximum != null && v > q.maximum)
      )
        throw Error('invalid')
    } else if (typeof v !== 'string' || v.length > 40 || parseValue(v, q.type) !== v)
      throw Error('invalid')
  }
}
export async function restore(file: File, catalog: Catalog, consent: boolean): Promise<Data> {
  if (file.size > 32000) throw Error('invalid')
  const d = JSON.parse(await file.text())
  if (
    d?.version !== 1 ||
    !Array.isArray(d.skipped) ||
    !d.profile ||
    !d.tasks ||
    Array.isArray(d.tasks) ||
    typeof d.tasks !== 'object' ||
    d.skipped.some((k: unknown) => typeof k !== 'string' || !Object.hasOwn(catalog.fields, k)) ||
    Object.entries(d.tasks).some(
      ([k, v]) => typeof v !== 'boolean' || !catalog.policies.some((p) => p.id === k),
    )
  )
    throw Error('invalid')
  validateProfile(d.profile, catalog, consent)
  return {
    ...initial,
    profile: d.profile,
    tasks: d.tasks,
    skipped: [...new Set<string>(d.skipped)],
    consent,
    started: true,
  }
}
