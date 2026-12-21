// Interaction mode switch: a "mode" row inside the Mouse & hands (Text: Physics) folder. Each type is its own build under v/<n>/.
// Each type's panel values are saved in localStorage and restored when you come back to it.
(() => {
  const list = [["6","1 · classic"],["now","2 · sand / old / silk"]]
  const base = document.currentScript.src.replace(/versions\.js.*$/, '')
  const m = location.pathname.match(/\/v\/(\d+)\//), cur = m ? m[1] : 'now'
  const key = 'type-settings:' + new URL(base).pathname + cur

  // every editable panel row, keyed by folder path + label (+ index when a label repeats)
  const rows = root => {
    const seen = {}, out = []
    for (const row of root.querySelectorAll('.tp-lblv:not([data-type-row])')) {
      const inputs = [...row.querySelectorAll('input,select')].filter(i => !i.readOnly && !i.disabled)
      if (!inputs.length) continue
      const path = []
      for (let f = row.closest('.tp-fldv'); f; f = f.parentElement.closest('.tp-fldv')) path.unshift(f.querySelector('.tp-fldv_t').textContent)
      let k = path.concat(row.querySelector('.tp-lblv_l')?.textContent.trim() || '').join('/')
      seen[k] = (seen[k] || 0) + 1
      if (seen[k] > 1) k += '#' + seen[k]
      out.push([k, inputs])
    }
    return out
  }
  const save = root => {
    const s = {}
    for (const [k, inputs] of rows(root)) s[k] = inputs.map(i => (i.type === 'checkbox' ? i.checked : i.value))
    try { localStorage.setItem(key, JSON.stringify(s)) } catch {}
  }
  const restore = root => {
    let s
    try { s = JSON.parse(localStorage.getItem(key)) } catch {}
    if (!s) return
    for (const [k, inputs] of rows(root)) {
      const v = s[k]
      if (!v || v.length !== inputs.length) continue
      inputs.forEach((i, n) => {
        if (i.type === 'checkbox') { if (i.checked !== v[n]) { i.checked = v[n]; i.dispatchEvent(new Event('change', { bubbles: true })) } }
        else if (i.value !== v[n]) { i.value = v[n]; i.dispatchEvent(new Event('change', { bubbles: true })) }
      })
    }
  }

  const sel = document.createElement('select')
  for (const [v, label] of list) sel.append(new Option(label, v))
  sel.value = cur

  let tries = 0
  const mount = () => {
    const root = document.querySelector('.tp-rotv')
    if (!root) {
      if (++tries < 40) return setTimeout(mount, 100)
      // no panel found: fall back to a small floating picker
      sel.style.cssText = 'position:fixed;left:10px;top:10px;z-index:99;font:12px ui-monospace,monospace'
      sel.onchange = () => (location.href = base + (sel.value === 'now' ? '' : 'v/' + sel.value + '/') + 'index.html')
      return document.body.append(sel)
    }
    const row = document.createElement('div')
    row.className = 'tp-lblv'
    row.dataset.typeRow = ''
    row.innerHTML = '<div class="tp-lblv_l">mode</div><div class="tp-lblv_v"><div class="tp-lstv"></div></div>'
    sel.className = 'tp-lstv_s'
    row.querySelector('.tp-lstv').append(sel)
    const fld = [...root.querySelectorAll('.tp-fldv')].find(f => /mouse|physics/i.test(f.querySelector('.tp-fldv_t').textContent))
    const c = fld?.querySelector('.tp-fldv_c') || root.querySelector('.tp-rotv_c') || root
    c.prepend(row)
    restore(root)
    sel.onchange = () => { save(root); location.href = base + (sel.value === 'now' ? '' : 'v/' + sel.value + '/') + 'index.html' }
    addEventListener('pagehide', () => save(root))
    document.addEventListener('visibilitychange', () => document.hidden && save(root))
  }
  mount()
})()
