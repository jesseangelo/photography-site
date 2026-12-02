import { useEffect, useMemo, useRef, useState } from 'react'
import { useProjects } from '../App'
import {
  validateProject, normalizeUnit, normalizeFrame, slugify,
  FRAME_TRANSITIONS, FRAME_WIDTHS, TEXT_VARIANTS, BREATH_SIZES
} from '../lib/projects'
import Unit from '../components/Unit'
import { ProjectFrames } from '../components/FrameView'

const TYPES = [
  { id: 'single', label: 'Single' },
  { id: 'pair', label: 'Diptych' },
  { id: 'wide', label: 'Spread' },
  { id: 'title', label: 'Title page' },
  { id: 'text', label: 'Text page' }
]
const FRAME_TYPE_LIST = [
  { id: 'title', label: 'Title' },
  { id: 'section', label: 'Section' },
  { id: 'text', label: 'Text' },
  { id: 'photo', label: 'Photo' },
  { id: 'pair', label: 'Diptych (legacy)' },
  { id: 'breath', label: 'Breath' },
  { id: 'end', label: 'End' }
]
const draftKey = slug => `ja-admin-draft-${slug}`
const clone = o => JSON.parse(JSON.stringify(o))

// Projects (or saved drafts) in the pre-frames "units" format are converted
// on load, so the full frames editor always opens. Without this, a draft
// saved by the old admin keeps the project stuck in the simple legacy
// editor (title + filename only — no captions, alt text, or widths).
function unitToFrame(unit) {
  const imgs = (unit.images || []).map(im => ({ src: im.src || '', alt: im.alt ?? im.title ?? '' }))
  const first = imgs[0] || { src: '', alt: '' }
  switch (unit.type) {
    case 'wide': return { type: 'photo', image: first, width: 'wide' }
    case 'pair': return { type: 'pair', images: imgs.length ? imgs : [{ src: '', alt: '' }, { src: '', alt: '' }] }
    case 'title': return { type: 'title', title: unit.text || '' }
    case 'text': return { type: 'text', variant: 'statement', body: unit.text || '' }
    default: return { type: 'photo', image: first, width: 'standard' }
  }
}

function unitsProjectToFrames(project) {
  if (!project || Array.isArray(project.frames) || !Array.isArray(project.units)) return project
  const { units, ...rest } = project
  return {
    ...rest,
    presentation: project.presentation || { mode: 'gallery', theme: 'light', defaultTransition: 'cut', snap: 'off' },
    frames: units.map(u => normalizeFrame(unitToFrame(u)))
  }
}

function defaultFrame(type, text) {
  switch (type) {
    case 'title': return { type: 'title', title: text || 'Untitled' }
    case 'section': return { type: 'section', title: text || '' }
    case 'text': return { type: 'text', variant: 'statement', body: text || '' }
    case 'photo': return { type: 'photo', image: { src: '', alt: text || '' }, width: 'standard' }
    case 'pair': return { type: 'pair', images: [{ src: '', alt: text || '' }, { src: '', alt: '' }] }
    case 'breath': return { type: 'breath', size: 'm' }
    case 'end': return { type: 'end', showNext: true }
    default: return { type: 'photo', image: { src: '', alt: '' }, width: 'standard' }
  }
}

// One-line description of a frame or unit, shown when its editor card is
// collapsed in the list so the sequence stays scannable.
function itemSummary(item, isFrames) {
  const base = p => (p || '').split('/').pop()
  if (!isFrames) {
    if (item.type === 'title' || item.type === 'text') return (item.text || '').slice(0, 60)
    return (item.images || []).map(im => base(im.src) || im.title || 'no image').join(' + ')
  }
  switch (item.type) {
    case 'photo': return base(item.image && item.image.src) || 'no image'
    case 'pair': return (item.images || []).map(im => base(im.src) || 'no image').join(' + ')
    case 'title': return item.title || ''
    case 'section': return item.title || item.label || ''
    case 'text': return (item.body || '').replace(/\s+/g, ' ').slice(0, 60)
    case 'breath': return `size ${item.size || 'm'}`
    case 'end': return 'closing frame'
    default: return ''
  }
}

function Thumb({ src, localUrl }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => { setFailed(false) }, [src, localUrl])
  const shown = localUrl || src
  if (!shown) return <div className="admin-thumb admin-thumb-empty">no image</div>
  if (failed) return <div className="admin-thumb admin-thumb-empty" title={src}>not on site yet</div>
  return <img className="admin-thumb" src={shown} alt="" loading="lazy" onError={() => setFailed(true)} />
}

// Buttons + panel for choosing an image without typing a filename:
// pick from the files already in the project's folder on the site, or
// browse the computer (the picked file's name fills in the src path).
function ImageChooser({ slug, folderImages, currentSrc, onPick, onBrowse }) {
  const [open, setOpen] = useState(false)
  const fileRef = useRef(null)
  const files = (folderImages && slug && folderImages[slug]) || []
  return (
    <div className="admin-chooser">
      <div className="admin-chooser-btns">
        <button type="button" disabled={!files.length} onClick={() => setOpen(o => !o)}>
          {open ? 'Close folder' : `Choose from folder (${files.length})`}
        </button>
        <button type="button" onClick={() => fileRef.current && fileRef.current.click()}>Browse…</button>
        <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }}
          onChange={e => { const f = e.target.files && e.target.files[0]; if (f) onBrowse(f); e.target.value = '' }} />
      </div>
      {open && (
        <div className="admin-pickgrid">
          {files.map(path => (
            <button type="button" key={path} className={path === currentSrc ? 'picked' : ''}
              title={path} onClick={() => { onPick(path); setOpen(false) }}>
              <img src={path} alt="" loading="lazy" />
              <span>{path.split('/').pop()}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// Shared browse handler: fills src from the picked file's name, previews the
// local file immediately, and (when supported) fills in its dimensions.
function useBrowse(slug, apply) {
  const [localUrl, setLocalUrl] = useState(null)
  const urlRef = useRef(null)
  const onBrowse = file => {
    const url = URL.createObjectURL(file)
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    urlRef.current = url
    setLocalUrl(url)
    const probe = new Image()
    probe.onload = () => apply(`/images/${slug}/${file.name}`, { w: probe.naturalWidth, h: probe.naturalHeight })
    probe.onerror = () => apply(`/images/${slug}/${file.name}`, null)
    probe.src = url
  }
  return [localUrl, onBrowse]
}

function ImageFields({ image, onChange, slug, folderImages, caption, onCaptionChange }) {
  const im = image || {}
  const set = (field, value) => onChange({ ...im, [field]: value })
  const [localUrl, onBrowse] = useBrowse(slug, (src, dims) =>
    onChange({ ...im, src, ...(dims ? { w: dims.w, h: dims.h } : {}) }))
  // The set-once fields (alt, mobile variant, pixel size, caption) live
  // behind a collapsed "Image details" toggle so the frame list stays
  // scannable; chips on the toggle say what is already filled in.
  const [detailsOpen, setDetailsOpen] = useState(false)
  const chips = []
  if (onCaptionChange && caption) chips.push('Caption set')
  if (im.mobileSrc) chips.push('Mobile file set')
  if (im.alt ?? im.title) chips.push('Alt set')
  if (im.w && im.h) chips.push(`${im.w} × ${im.h}`)
  return (
    <div>
      <div className="admin-srcrow">
        <Thumb src={im.src} localUrl={localUrl} />
        <div className="admin-srcmain">
          <label className="admin-srclabel">Image file
            <input placeholder="/images/project/file.jpg" value={im.src || ''} onChange={e => set('src', e.target.value)} />
          </label>
          <ImageChooser slug={slug} folderImages={folderImages} currentSrc={im.src}
            onPick={path => set('src', path)} onBrowse={onBrowse} />
        </div>
      </div>
      <div className="admin-details">
        <button type="button" className="admin-details-toggle" aria-expanded={detailsOpen}
          onClick={() => setDetailsOpen(o => !o)}>
          <span>{detailsOpen ? '▾' : '▸'} Image details</span>
          {chips.map(c => <span key={c} className="admin-chip">{c}</span>)}
        </button>
        {detailsOpen && (
          <div className="admin-frame-fields">
            {onCaptionChange && (
              <label className="full">Caption (leave empty to hide)
                <input value={caption || ''} onChange={e => onCaptionChange(e.target.value)} />
              </label>
            )}
            <label>Alt text
              <input placeholder="Describes the image" value={im.alt ?? im.title ?? ''} onChange={e => set('alt', e.target.value)} />
            </label>
            <label>Mobile file (optional)
              <input placeholder="/images/project/file-mobile.jpg" value={im.mobileSrc || ''} onChange={e => set('mobileSrc', e.target.value)} />
            </label>
            <label>Width px
              <input type="number" value={im.w || ''} onChange={e => set('w', e.target.value === '' ? undefined : Number(e.target.value))} />
            </label>
            <label>Height px
              <input type="number" value={im.h || ''} onChange={e => set('h', e.target.value === '' ? undefined : Number(e.target.value))} />
            </label>
          </div>
        )}
      </div>
    </div>
  )
}

function UnitImageFields({ image, onChange, slug, folderImages }) {
  const im = image || {}
  const set = (field, value) => onChange({ ...im, [field]: value })
  const [localUrl, onBrowse] = useBrowse(slug, src => onChange({ ...im, src }))
  return (
    <div className="admin-srcrow">
      <Thumb src={im.src} localUrl={localUrl} />
      <div className="admin-srcmain">
        <div className="admin-image-fields">
          <input placeholder="Frame title" value={im.title || ''} onChange={e => set('title', e.target.value)} />
          <input placeholder="/images/project/file.jpg" value={im.src || ''} onChange={e => set('src', e.target.value)} />
        </div>
        <ImageChooser slug={slug} folderImages={folderImages} currentSrc={im.src}
          onPick={path => set('src', path)} onBrowse={onBrowse} />
      </div>
    </div>
  )
}

function FrameFields({ frame, update, slug, folderImages }) {
  const set = patch => update({ ...frame, ...patch })
  return (
    <div>
      <div className="admin-frame-fields" style={{ marginBottom: 8 }}>
        <label>Transition in
          <select value={frame.enter || ''} onChange={e => set({ enter: e.target.value || undefined })}>
            <option value="">Project default</option>
            {FRAME_TRANSITIONS.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label>Tone
          <select value={frame.tone || ''} onChange={e => set({ tone: e.target.value || undefined })}>
            <option value="">Inherit</option>
            <option value="paper">paper</option>
            <option value="ink">ink</option>
          </select>
        </label>
      </div>

      {frame.type === 'title' && (
        <div className="admin-frame-fields">
          <label className="full">Title
            <input value={frame.title || ''} onChange={e => set({ title: e.target.value })} />
          </label>
          <label>Subtitle
            <input value={frame.subtitle || ''} onChange={e => set({ subtitle: e.target.value })} />
          </label>
          <label>Label
            <input value={frame.label || ''} onChange={e => set({ label: e.target.value })} />
          </label>
          <div className="full"><ImageFields image={frame.image} onChange={image => set({ image })} slug={slug} folderImages={folderImages} /></div>
        </div>
      )}

      {frame.type === 'section' && (
        <div className="admin-frame-fields">
          <label>Label
            <input value={frame.label || ''} onChange={e => set({ label: e.target.value })} />
          </label>
          <label>Title
            <input value={frame.title || ''} onChange={e => set({ title: e.target.value })} />
          </label>
          <label className="full">Note
            <input value={frame.note || ''} onChange={e => set({ note: e.target.value })} />
          </label>
        </div>
      )}

      {frame.type === 'text' && (
        <div className="admin-frame-fields">
          <label>Variant
            <select value={frame.variant || 'statement'} onChange={e => set({ variant: e.target.value })}>
              {TEXT_VARIANTS.map(v => <option key={v} value={v}>{v}</option>)}
            </select>
          </label>
          <label className="full">Body (blank line = new paragraph)
            <textarea rows={6} value={frame.body || ''} onChange={e => set({ body: e.target.value })} />
          </label>
          <div className="full"><ImageFields image={frame.image} onChange={image => set({ image })} slug={slug} folderImages={folderImages} /></div>
        </div>
      )}

      {frame.type === 'photo' && (
        <div>
          <div className="admin-unit-head" style={{ marginBottom: 8 }}>
            <span style={{ fontSize: 12, color: 'var(--quiet)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>Width</span>
            <div className="admin-type-seg">
              {FRAME_WIDTHS.map(w => (
                <button key={w} className={(frame.width || 'standard') === w ? 'active' : ''} onClick={() => set({ width: w })}>{w}</button>
              ))}
            </div>
          </div>
          <ImageFields image={frame.image} onChange={image => set({ image })} slug={slug} folderImages={folderImages}
            caption={frame.caption} onCaptionChange={value => set({ caption: value })} />
        </div>
      )}

      {frame.type === 'pair' && (
        <div>
          {(frame.images || []).map((im, j) => (
            <div key={j} style={{ marginBottom: 10 }}>
              <p style={{ fontSize: 12, color: 'var(--quiet)', margin: '0 0 6px' }}>Image {j + 1}</p>
              <ImageFields image={im} slug={slug} folderImages={folderImages} onChange={image => {
                const images = (frame.images || []).slice()
                images[j] = image
                set({ images })
              }} />
            </div>
          ))}
        </div>
      )}

      {frame.type === 'breath' && (
        <div className="admin-unit-head">
          <span style={{ fontSize: 12, color: 'var(--quiet)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>Size</span>
          <div className="admin-type-seg">
            {BREATH_SIZES.map(s => (
              <button key={s} className={(frame.size || 'm') === s ? 'active' : ''} onClick={() => set({ size: s })}>{s}</button>
            ))}
          </div>
        </div>
      )}

      {frame.type === 'end' && (
        <div className="admin-frame-fields">
          <label className="full">Closing text
            <textarea rows={3} value={frame.text || ''} onChange={e => set({ text: e.target.value })} />
          </label>
          <label>Book slug (optional)
            <input placeholder="none-of-this-belongs-here" value={frame.bookSlug || ''} onChange={e => set({ bookSlug: e.target.value })} />
          </label>
          <label className="admin-check">
            <input type="checkbox" checked={frame.showNext !== false} onChange={e => set({ showNext: e.target.checked })} />
            Show next-project link
          </label>
        </div>
      )}
    </div>
  )
}

export default function Admin() {
  const { projects, loading, error } = useProjects()
  const [slug, setSlug] = useState(null)
  const [project, setProject] = useState(null)
  const [jsonText, setJsonText] = useState('')
  const [jsonDirty, setJsonDirty] = useState(false)
  const [jsonMsg, setJsonMsg] = useState('')
  const [dragIdx, setDragIdx] = useState(null)
  const [openIdx, setOpenIdx] = useState(0)
  const [folderImages, setFolderImages] = useState(null)
  const [focusReq, setFocusReq] = useState(null)
  const [extraProjects, setExtraProjects] = useState([])
  const [showNew, setShowNew] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newMsg, setNewMsg] = useState('')
  const [addType, setAddType] = useState('single')
  const [addTitle, setAddTitle] = useState('')
  const [addPartner, setAddPartner] = useState('')
  const dirtyRef = useRef(false)

  // Dark mode for the admin only: a saved choice wins, otherwise follow the
  // OS setting. The class goes on <body> so the whole page (site header and
  // preview included) flips with it, and is removed when leaving the admin.
  const [theme, setTheme] = useState(() => {
    try {
      const saved = localStorage.getItem('ja-admin-theme')
      if (saved === 'dark' || saved === 'light') return saved
    } catch { /* storage unavailable */ }
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  })
  useEffect(() => {
    document.body.classList.toggle('admin-dark', theme === 'dark')
    try { localStorage.setItem('ja-admin-theme', theme) } catch { /* ignore */ }
    return () => document.body.classList.remove('admin-dark')
  }, [theme])

  // The admin page runs wider than the public site's text column so the
  // two-column layout has room; the class also scopes that widening to
  // this page only.
  useEffect(() => {
    document.body.classList.add('admin-page')
    return () => document.body.classList.remove('admin-page')
  }, [])

  // Preview column width: a manual Phone / Full toggle (not driven by the
  // window size), remembered between visits. Phones are the site's main
  // audience, so phone width is the default.
  const [previewWidth, setPreviewWidth] = useState(() => {
    try {
      const saved = localStorage.getItem('ja-admin-preview')
      if (saved === 'phone' || saved === 'full') return saved
    } catch { /* storage unavailable */ }
    return 'phone'
  })
  useEffect(() => {
    try { localStorage.setItem('ja-admin-preview', previewWidth) } catch { /* ignore */ }
  }, [previewWidth])

  // Published projects plus draft-only projects created here and not yet
  // added to the site (they live only as local drafts until published).
  const allProjects = useMemo(() => {
    const extras = extraProjects.filter(e => !projects.some(p => p.slug === e.slug))
    return [...projects, ...extras]
  }, [projects, extraProjects])
  const isUnpublished = !!project && !projects.some(p => p.slug === project.slug)

  useEffect(() => {
    if (!projects.length) return
    const found = []
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)
        if (!key || !key.startsWith('ja-admin-draft-')) continue
        const s = key.slice('ja-admin-draft-'.length)
        if (projects.some(p => p.slug === s)) continue
        const draft = JSON.parse(localStorage.getItem(key))
        if (draft && (Array.isArray(draft.frames) || Array.isArray(draft.units))) {
          found.push({ slug: s, title: draft.title || s, unpublished: true, frames: [{ type: 'title', title: draft.title || s }] })
        }
      }
    } catch { /* ignore */ }
    setExtraProjects(found)
  }, [projects])

  const isFrames = !!project && Array.isArray(project.frames)
  const itemKey = isFrames ? 'frames' : 'units'
  const items = useMemo(() => (project ? (project[itemKey] || []) : []), [project, itemKey])
  const typeList = isFrames ? FRAME_TYPE_LIST : TYPES

  useEffect(() => {
    if (!slug && projects.length) setSlug(projects[0].slug)
  }, [projects, slug])

  useEffect(() => {
    let live = true
    fetch('/data/images-index.json')
      .then(r => (r.ok ? r.json() : null))
      .then(data => { if (live && data) setFolderImages(data) })
      .catch(() => { /* picker just stays unavailable */ })
    return () => { live = false }
  }, [])

  // After an up/down move, keep the moved item in view, flash it, and put
  // keyboard focus on its same-direction button so it can be clicked again
  // (or Enter pressed) without hunting for it.
  useEffect(() => {
    if (!focusReq) return
    const el = document.querySelector(`[data-admin-idx="${focusReq.idx}"]`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      el.classList.remove('admin-unit-flash')
      void el.offsetWidth
      el.classList.add('admin-unit-flash')
      const btn = el.querySelector(`button[aria-label="${focusReq.dir < 0 ? 'Move up' : 'Move down'}"]`)
      if (btn) btn.focus({ preventScroll: true })
    }
  }, [focusReq])

  useEffect(() => {
    setAddType(isFrames ? 'photo' : 'single')
  }, [isFrames])

  useEffect(() => {
    if (!slug) return
    const source = allProjects.find(p => p.slug === slug)
    if (!source) return
    let initial = clone(source)
    let fromDraft = false
    try {
      const saved = localStorage.getItem(draftKey(slug))
      if (saved) { initial = JSON.parse(saved); fromDraft = true }
    } catch { /* ignore */ }
    const converted = unitsProjectToFrames(initial)
    if (converted !== initial && fromDraft) {
      try { localStorage.setItem(draftKey(slug), JSON.stringify(converted)) } catch { /* ignore */ }
    }
    setProject(converted)
    setOpenIdx(0)
    setJsonMsg('')
    setJsonDirty(false)
    dirtyRef.current = false
  }, [slug, allProjects])

  useEffect(() => {
    if (project && !dirtyRef.current) setJsonText(JSON.stringify(project, null, 2))
  }, [project])

  const save = next => {
    setProject(next)
    try { localStorage.setItem(draftKey(next.slug), JSON.stringify(next)) } catch { /* ignore */ }
  }

  const updateField = (field, value) => save({ ...project, [field]: value })
  const updatePresentation = patch =>
    save({ ...project, presentation: { ...(project.presentation || {}), ...patch } })
  const updateItem = (i, item) => {
    const list = items.slice()
    list[i] = item
    save({ ...project, [itemKey]: list })
  }
  const move = (i, dir) => {
    const j = i + dir
    if (j < 0 || j >= items.length) return
    const list = items.slice()
    ;[list[i], list[j]] = [list[j], list[i]]
    save({ ...project, [itemKey]: list })
    setOpenIdx(j)
    setFocusReq({ idx: j, dir, n: Date.now() })
  }
  const removeItem = i => {
    save({ ...project, [itemKey]: items.filter((_, idx) => idx !== i) })
    setOpenIdx(o => (i < o ? o - 1 : i === o ? Math.min(o, items.length - 2) : o))
  }
  const reorder = (from, to) => {
    if (from === to || from == null) return
    const list = items.slice()
    const [moved] = list.splice(from, 1)
    list.splice(to, 0, moved)
    save({ ...project, [itemKey]: list })
    setOpenIdx(to)
  }
  const addItem = () => {
    setOpenIdx(items.length)
    if (isFrames) {
      save({ ...project, frames: [...items, defaultFrame(addType, addTitle)] })
    } else {
      let unit
      if (addType === 'title' || addType === 'text') {
        unit = { type: addType, text: addTitle }
      } else if (addType === 'pair') {
        unit = { type: 'pair', images: [{ title: addTitle, src: '' }, { title: addPartner, src: '' }] }
      } else {
        unit = { type: addType, images: [{ title: addTitle, src: '' }] }
      }
      save({ ...project, units: [...items, normalizeUnit(unit)] })
    }
    setAddTitle(''); setAddPartner('')
  }
  // Image pool: every file in the project's folder (natural-sorted, so
  // Sogni-2 comes before Sogni-10), which of them are already placed in a
  // frame, and adding the rest as photo frames in bulk.
  const poolFiles = useMemo(() => {
    const files = (folderImages && slug && folderImages[slug]) || []
    return [...files].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  }, [folderImages, slug])
  const usedSrcs = useMemo(() => {
    const map = new Map()
    items.forEach((f, idx) => {
      const srcs = Array.isArray(f.images) ? f.images.map(im => im.src) : [f.image && f.image.src]
      srcs.forEach(s => { if (s && !map.has(s)) map.set(s, idx) })
    })
    return map
  }, [items])
  const unusedFiles = poolFiles.filter(p => !usedSrcs.has(p))
  const saveFn = fn => {
    setProject(cur => {
      if (!cur) return cur
      const next = fn(cur)
      if (next !== cur) {
        try { localStorage.setItem(draftKey(next.slug), JSON.stringify(next)) } catch { /* ignore */ }
      }
      return next
    })
  }
  const appendPhotoFrames = paths => {
    if (!paths.length || !isFrames) return
    const start = items.length
    save({ ...project, frames: [...items, ...paths.map(src => ({ type: 'photo', image: { src, alt: '' }, width: 'standard' }))] })
    setOpenIdx(start)
    // Fill in each new frame's real pixel dimensions once its image loads;
    // the src check keeps the patch off any frame that has since moved.
    paths.forEach((src, k) => {
      const probe = new Image()
      probe.onload = () => saveFn(cur => {
        if (!Array.isArray(cur.frames)) return cur
        const at = start + k
        const frame = cur.frames[at]
        if (!frame || !frame.image || frame.image.src !== src) return cur
        const frames = cur.frames.slice()
        frames[at] = { ...frame, image: { ...frame.image, w: probe.naturalWidth, h: probe.naturalHeight } }
        return { ...cur, frames }
      })
      probe.src = src
    })
  }

  const applyJson = () => {
    let data
    try { data = JSON.parse(jsonText) } catch (e) { setJsonMsg(`That JSON doesn’t parse: ${e.message}`); return }
    const problem = validateProject(data)
    if (problem) { setJsonMsg(problem); return }
    data.slug = slug
    if (Array.isArray(data.frames)) data.frames = data.frames.map(normalizeFrame)
    else data = unitsProjectToFrames(data)
    save(data)
    setJsonDirty(false); dirtyRef.current = false
    setJsonMsg('Applied. The editor and preview now match the JSON.')
  }
  const downloadJson = () => {
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = `${slug}.json`; a.click()
    URL.revokeObjectURL(url)
  }
  const reset = () => {
    if (isUnpublished) {
      // A never-published project exists only as this draft — reset means discard it.
      try { localStorage.removeItem(draftKey(slug)) } catch { /* ignore */ }
      setExtraProjects(prev => prev.filter(e => e.slug !== slug))
      setProject(null)
      setSlug(projects[0] ? projects[0].slug : null)
      return
    }
    const published = projects.find(p => p.slug === slug)
    try { localStorage.removeItem(draftKey(slug)) } catch { /* ignore */ }
    setProject(clone(published))
    setJsonDirty(false); dirtyRef.current = false
    setJsonMsg('Reset to the published version.')
  }

  const createProject = () => {
    const title = newTitle.trim()
    const s = slugify(title)
    if (!title || !s) { setNewMsg('Give the project a title first.'); return }
    if (allProjects.some(p => p.slug === s)) { setNewMsg(`“${s}” is already taken — pick a different title.`); return }
    const proj = {
      slug: s, title, year: String(new Date().getFullYear()), intro: '', statement: '',
      presentation: { mode: 'gallery', theme: 'light' },
      frames: [{ type: 'title', title }]
    }
    try { localStorage.setItem(draftKey(s), JSON.stringify(proj)) } catch { /* ignore */ }
    setExtraProjects(prev => [...prev, { slug: s, title, unpublished: true, frames: proj.frames }])
    setNewTitle(''); setNewMsg(''); setShowNew(false)
    setSlug(s)
  }

  const previewItems = useMemo(() => items, [items])

  if (loading) return <p className="status">Loading…</p>
  if (error) return <p className="status">Couldn’t load the projects. {error}</p>
  if (!project) return <p className="status">No projects found.</p>

  const presentation = project.presentation || {}

  return (
    <div className="admin">
      <div className="admin-head">
        <h1>Admin</h1>
        <button className="admin-theme-toggle" onClick={() => setTheme(t => (t === 'dark' ? 'light' : 'dark'))}>
          {theme === 'dark' ? '☀ Light mode' : '☾ Dark mode'}
        </button>
      </div>
      <p className="admin-note">
        This page is unlinked — you’re here by bookmark. It holds no credentials and can’t publish.
        Edits save as a draft in this browser only. To publish: download the JSON, drop it into
        <code> public/data/projects/</code> in the site project (replacing the old file), and redeploy.
        New image files go in <code>public/images/&lt;project&gt;/</code>; in each frame use
        <em> Choose from folder</em> to pick a file that’s already there, or <em>Browse…</em> to take the
        filename from a file on this computer (that file still needs to be copied into the folder before deploying).
        Projects marked <em>hidden</em> stay off the home index but still open by direct URL; that flag lives in
        <code> public/data/projects-index.json</code>, not in the project JSON.
      </p>

      <div className="admin-switcher">
        {allProjects.map(p => (
          <button key={p.slug} className={p.slug === slug ? 'active' : ''} onClick={() => setSlug(p.slug)}>
            {p.title}{p.hidden ? ' · hidden' : ''}{p.unpublished ? ' · new' : ''}
          </button>
        ))}
        <button onClick={() => { setShowNew(v => !v); setNewMsg('') }}>+ New project</button>
      </div>

      {showNew && (
        <div className="admin-newform">
          <input placeholder="New project title" value={newTitle} onChange={e => setNewTitle(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') createProject() }} />
          <button onClick={createProject}>Create draft</button>
          <button onClick={() => setShowNew(false)}>Cancel</button>
          {newTitle.trim() ? <span className="admin-newslug">slug: {slugify(newTitle) || '—'}</span> : null}
          {newMsg ? <span className="admin-dirty">{newMsg}</span> : null}
        </div>
      )}

      {isUnpublished && (
        <div className="admin-unpub">
          <strong>New project — not on the site yet.</strong> It exists only as a draft in this browser.
          To publish it: use <em>Download JSON</em> below and save the file as
          <code> public/data/projects/{slug}.json</code>, add this line to
          <code> public/data/projects-index.json</code>:
          <code> {`{ "slug": "${slug}", "file": "${slug}.json" }`}</code>
          (add <code>"hidden": true</code> to keep it off the home page at first), create the folder
          <code> public/images/{slug}/</code> for its images, then redeploy.
        </div>
      )}

      <div className="admin-layout">
      <div className="admin-col-edit">
      <section className="admin-fields">
        <label>Title <input value={project.title || ''} onChange={e => updateField('title', e.target.value)} /></label>
        <label>Year <input value={project.year || ''} onChange={e => updateField('year', e.target.value)} /></label>
        <label className="wide-field">Intro <textarea rows={2} value={project.intro || ''} onChange={e => updateField('intro', e.target.value)} /></label>
        <label className="wide-field">Statement <textarea rows={3} value={project.statement || ''} onChange={e => updateField('statement', e.target.value)} /></label>
      </section>

      {isFrames && (
        <section className="admin-presentation">
          <h2>Presentation</h2>
          <div className="admin-presentation-grid">
            <label>Mode
              <select value={presentation.mode || 'gallery'} onChange={e => updatePresentation({ mode: e.target.value })}>
                <option value="gallery">gallery</option>
                <option value="story">story</option>
              </select>
            </label>
            <label>Theme
              <select value={presentation.theme || (presentation.mode === 'story' ? 'dark' : 'light')} onChange={e => updatePresentation({ theme: e.target.value })}>
                <option value="light">light</option>
                <option value="dark">dark</option>
              </select>
            </label>
            <label>Default transition
              <select value={presentation.defaultTransition || ''} onChange={e => updatePresentation({ defaultTransition: e.target.value || undefined })}>
                <option value="">Mode default</option>
                {FRAME_TRANSITIONS.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
            <label>Snap (story mode)
              <select value={presentation.snap || ''} onChange={e => updatePresentation({ snap: e.target.value || undefined })}>
                <option value="">Default</option>
                <option value="soft">soft</option>
                <option value="off">off</option>
              </select>
            </label>
          </div>
        </section>
      )}

      <section className="admin-units">
        {items.map((item, i) => {
          const open = openIdx === i
          return (
          <div
            key={i}
            className={`admin-unit${open ? '' : ' collapsed'}`}
            data-admin-idx={i}
            draggable
            onDragStart={() => setDragIdx(i)}
            onDragOver={e => e.preventDefault()}
            onDrop={() => { reorder(dragIdx, i); setDragIdx(null) }}
          >
            <div className="admin-unit-head">
              <button type="button" className="admin-collapse-toggle" aria-expanded={open}
                aria-label={open ? 'Collapse frame' : 'Expand frame'}
                onClick={() => setOpenIdx(open ? -1 : i)}>{open ? '▾' : '▸'}</button>
              <span className="admin-unit-num">#{i + 1}</span>
              <div className="admin-type-seg">
                {typeList.map(t => (
                  <button key={t.id} className={item.type === t.id ? 'active' : ''}
                    onClick={() => { setOpenIdx(i); updateItem(i, isFrames ? normalizeFrame({ ...item, type: t.id }) : normalizeUnit({ ...item, type: t.id })) }}>{t.label}</button>
                ))}
              </div>
              {!open && <span className="admin-unit-summary">{itemSummary(item, isFrames)}</span>}
              <div className="admin-unit-actions">
                <button onClick={() => move(i, -1)} aria-label="Move up">↑</button>
                <button onClick={() => move(i, 1)} aria-label="Move down">↓</button>
                <button onClick={() => removeItem(i)} aria-label="Remove">✕</button>
              </div>
            </div>
            {open && (isFrames ? (
              <FrameFields frame={item} update={item2 => updateItem(i, item2)} slug={slug} folderImages={folderImages} />
            ) : (item.type === 'title' || item.type === 'text') ? (
              <textarea className="admin-unit-text" rows={item.type === 'text' ? 6 : 2}
                value={item.text || ''} onChange={e => updateItem(i, { ...item, text: e.target.value })} />
            ) : (
              <div className="admin-unit-images">
                {(item.images || []).map((im, j) => (
                  <UnitImageFields key={j} image={im} slug={slug} folderImages={folderImages}
                    onChange={image => {
                      const images = item.images.slice(); images[j] = image
                      updateItem(i, { ...item, images })
                    }} />
                ))}
              </div>
            ))}
          </div>
          )
        })}
      </section>

      <section className="admin-add">
        <h2>Add a {isFrames ? 'frame' : 'unit'}</h2>
        <div className="admin-add-row">
          <select value={addType} onChange={e => setAddType(e.target.value)}>
            {typeList.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
          <input placeholder={addType === 'title' || addType === 'text' ? 'Page text' : 'Frame title'} value={addTitle} onChange={e => setAddTitle(e.target.value)} />
          {!isFrames && addType === 'pair' && <input placeholder="Partner frame title" value={addPartner} onChange={e => setAddPartner(e.target.value)} />}
          <button onClick={addItem}>Add</button>
        </div>
      </section>

      <section className="admin-json">
        <h2>JSON</h2>
        <textarea rows={16} value={jsonText} onChange={e => { setJsonText(e.target.value); setJsonDirty(true); dirtyRef.current = true }} />
        {jsonMsg ? <p className="admin-json-msg">{jsonMsg}</p> : null}
        <div className="admin-json-actions">
          <button onClick={applyJson}>Apply JSON</button>
          <button onClick={downloadJson}>Download JSON</button>
          <button onClick={reset}>{isUnpublished ? 'Discard new project' : 'Reset to published'}</button>
          {jsonDirty ? <span className="admin-dirty">JSON edited — not yet applied</span> : null}
        </div>
      </section>
      </div>

      <div className="admin-col-side">
      <div className="admin-side-sticky">
        <section className="admin-preview">
          <div className="admin-preview-head">
            <h2>Visitor preview</h2>
            <div className="admin-type-seg">
              <button type="button" className={previewWidth === 'phone' ? 'active' : ''} onClick={() => setPreviewWidth('phone')}>Phone</button>
              <button type="button" className={previewWidth === 'full' ? 'active' : ''} onClick={() => setPreviewWidth('full')}>Full</button>
            </div>
          </div>
          <div className={`admin-preview-box ${previewWidth === 'phone' ? 'is-phone' : 'is-full'}`}>
            <h1>{project.title}</h1>
            {project.intro ? <p className="project-intro">{project.intro}</p> : null}
            {isFrames
              ? <ProjectFrames project={project} />
              : previewItems.map((u, idx) => <Unit key={idx} unit={u} />)}
          </div>
        </section>

        {isFrames && poolFiles.length > 0 && (
          <section className="admin-pool">
            <div className="admin-pool-head">
              <h2>Image pool</h2>
              <span className="admin-pool-count">{poolFiles.length} in folder · {unusedFiles.length} unused</span>
              <button type="button" disabled={!unusedFiles.length} onClick={() => appendPhotoFrames(unusedFiles)}>
                Import all unused ({unusedFiles.length})
              </button>
            </div>
            <div className="admin-poolgrid">
              {poolFiles.map(path => {
                const usedAt = usedSrcs.get(path)
                return (
                  <div key={path} className={`admin-pool-item${usedAt != null ? ' used' : ''}`}>
                    <img src={path} alt="" loading="lazy" />
                    <span className="admin-pool-name" title={path}>{path.split('/').pop()}</span>
                    {usedAt != null
                      ? <span className="admin-pool-badge">Frame #{usedAt + 1}</span>
                      : <button type="button" onClick={() => appendPhotoFrames([path])}>+ Add frame</button>}
                  </div>
                )
              })}
            </div>
          </section>
        )}
      </div>
      </div>
      </div>
    </div>
  )
}
